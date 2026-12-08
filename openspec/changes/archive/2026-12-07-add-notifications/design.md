# Design

## Context

- **Dónde terminan las ejecuciones:**
  - `ExecutionService`: guarda el estado final en dos puntos de `execution-service.ts`, el fin normal y el error o cancelación;
  - `IngestionService.complete`: ejecuciones publicadas desde CI;
  - `recoverInterruptedExecutions`: al arrancar, marca como `ERROR` lo que quedó a medias.
- **Piezas que ya existen:**
  - el cifrado de secretos (`core/settings/secret-box.ts`);
  - el mailer (`core/accounts/mailer.ts`: Resend o buzón de desarrollo);
  - el triage asíncrono de la IA (`AiService.startExecutionTriage`, registro `ai_analyses` con estado);
  - la identidad de test y el histórico (`core/analytics/test-identity.ts`, `test-history.ts`);
  - la lectura de ejecuciones por proyecto y periodo (`listProjectExecutionsSince`).
- **Persistencia:** SQLite con migraciones; la última es la 5.

## Goals / Non-Goals

**Goals:**
- Avisos fiables y sin spam, desacoplados de la ejecución: un fallo al notificar nunca cambia el resultado de una ejecución.
- Un único punto de evaluación para ejecuciones locales y de CI.
- Formatos nativos de cada canal, con enlace de vuelta a Qualnexa.

**Non-Goals:**
- Bots interactivos (botones que relancen ejecuciones desde Slack), hilos de Slack (los webhooks no devuelven `ts`) o apps de Slack/Teams con OAuth.
- Preferencias de notificación por usuario (las reglas son del espacio de trabajo).
- Resúmenes programados (diario/semanal), que irían en una fase posterior con un planificador.
- Otros canales (Discord, Mattermost, webhooks genéricos). `ALLOW_ANY_HOST` permite usar endpoints compatibles con Slack, sin garantías.

## Decisions

### 1. Evento de ejecución terminada en proceso

**Decisión:** nuevo módulo `core/execution/execution-events.ts` con `onExecutionFinished(listener)` y `emitExecutionFinished(job)`.
- **Quién emite:** `ExecutionService` (tras guardar el estado final) e `IngestionService` (tras guardar una publicación nueva; un duplicado no emite).
- **Recuperadas al arrancar:** no se emiten, para no avisar en masa al reiniciar.
- **Cómo se llama a los listeners:** con `queueMicrotask` y `try/catch`, de modo que la ejecución nunca espera ni se rompe.

**Alternativa descartada:** detectar el cambio de estado dentro de `saveExecutionJob`. Mezcla persistencia con efectos secundarios y dispararía también en la recuperación del arranque.

### 2. Datos

Migración 6:
- **`notification_channels`:** `id`, `type` (`SLACK` | `TEAMS` | `EMAIL`), `name`, `config` (JSON; la URL del webhook va cifrada con secret-box; para email, los destinatarios en claro), `enabled`, `created_at`, `updated_at`, `created_by`.
- **`notification_rules`:** `id`, `name`, `enabled`, `events` (JSON), `filters` (JSON: `projectIds`, `environments`, `branches`, `origins`), `pass_rate_threshold`, `channel_ids` (JSON), `include_ai`, fechas y autor.
- **`notification_deliveries`:** `id`, `rule_id`, `channel_id`, `event`, `kind` (`ALERT` | `AI_FOLLOW_UP` | `TEST`), `project_id`, `execution_id`, `dedup_key`, `status` (`SENT` | `FAILED` | `SUPPRESSED` | `SKIPPED`), `attempts`, `error`, `summary`, `created_at`, `sent_at`.
  - Índices: `(dedup_key, created_at)` y `created_at`.
  - Se guardan los 2.000 envíos más recientes y se poda al insertar.

### 3. Detección de eventos (`event-detector.ts`, función pura con tests)

Entrada: la ejecución terminada y las ejecuciones terminadas del mismo proyecto en los últimos 14 días. Ámbito = entorno + rama (`__none__` si falta, como en Compare).
- **EXECUTION_FAILED:** el estado es `FAILED`, `ERROR` o `TIMEOUT`. Tests afectados: los fallidos.
- **REGRESSION:** se compara con la ejecución terminada anterior del mismo ámbito (en `testKeyOf`). Tests que tenían resultado de pasar (`PASSED`/`FLAKY`) y ahora `FAILED`. Sin ejecución anterior no hay regresión.
- **RECOVERED:** el estado es `PASSED` y la anterior del ámbito era `FAILED`, `ERROR` o `TIMEOUT`.
- **NEW_FLAKY:**
  - para cada test de esta ejecución, sus 10 últimos resultados del ámbito incluyendo esta (`FLAKY` cuenta como inestable en sí);
  - es nuevo si ahora hay pasa y falla, y en los 10 anteriores sin esta no los había.
- **PASS_RATE_DROP:**
  - pass rate de ejecuciones del proyecto en 7 días, con y sin esta ejecución (todas las ramas y entornos);
  - el umbral es de cada regla, así que el detector devuelve ambos valores y cada regla decide si se cruzó;
  - se exigen al menos 3 ejecuciones en la ventana, para no disparar con la primera.

### 4. Coincidencia de reglas

Una regla aplica si:
- está activa;
- incluye el evento;
- el proyecto está en `projectIds` (o la lista está vacía);
- el entorno coincide (lista vacía = todos; `__none__` = sin entorno);
- la rama coincide con algún patrón (`*` = cualquier secuencia; `release/*`);
- el origen coincide (`MANUAL`/`SCHEDULED`/`API` = local, `CI` = CI).

### 5. Mensajes (`formatters/`)

**Modelo común `NotificationMessage`:** título, severidad (`critical` | `warning` | `good`), hechos clave/valor, hasta 5 tests (nombre y primera línea del fallo, recortada a 200 caracteres), URL del reporte (`FRONTEND_URL/#/reports/<id>`) y URL del pipeline. Todo el texto pasa por la redacción de secretos de la IA antes de salir.

**Formato por canal:**
- **Slack:** `{ text, blocks: [header, section con fields, section con tests en mrkdwn, actions con botones "Open report" / "Pipeline"] }`. Se escapan `&`, `<` y `>`.
- **Teams:** `{ type: "message", attachments: [{ contentType: "application/vnd.microsoft.card.adaptive", content: AdaptiveCard 1.4 }] }` con FactSet, lista de tests y `Action.OpenUrl`. Este formato lo aceptan tanto los webhooks de Workflows como los conectores clásicos.
- **Email:** con el mailer existente; asunto `[Qualnexa] <evento> · <proyecto>`; HTML escapado y texto plano.

### 6. Envío, reintentos y deduplicación (`dispatcher.ts`)

**Deduplicación:**
- `dedup_key = sha256(rule|channel|event|project|env|branch|sorted(testKeys) o estado)`;
- si hay un envío `SENT` con la misma clave en 6 horas, se registra `SUPPRESSED` y no se envía;
- `RECOVERED` y `PASS_RATE_DROP` usan el evento y el ámbito, sin tests.

**Envío:**
- con `fetch` y timeout de 10 s;
- reintenta ante error de red, 429 o 5xx, con esperas de 2 s, 10 s y 30 s (respeta `Retry-After` si llega);
- 4xx = fallo definitivo;
- el error guardado lleva código y los primeros 300 caracteres del cuerpo, nunca la URL.

**Concurrencia:** los envíos de una ejecución se hacen en paralelo por canal.

### 7. Análisis de IA

**Inicio del triage:** si alguna regla disparada tiene `include_ai`, la ejecución es `FAILED`/`ERROR`/`TIMEOUT` y la IA está lista, el dispatcher llama a `startExecutionTriage` (que reutiliza un triage ya en curso).

**Seguimiento:**
- consulta su registro cada 10 s, con un máximo de 20 minutos (los modelos locales tardan 2-4 min);
- al completarse, envía un `AI_FOLLOW_UP` a los canales de esas reglas con veredicto, confianza, causa raíz y corrección sugerida;
- si falla o caduca, registra `SKIPPED` con el motivo.

**Al reiniciar:** el seguimiento vive en memoria y se pierde (el aviso principal ya salió). Se documenta.

### 8. Seguridad de los webhooks

**Validación de la URL:**
- `https:` obligatorio;
- host en lista blanca: Slack `hooks.slack.com`; Teams `*.webhook.office.com`, `*.logic.azure.com` y `*.environment.api.powerplatform.com`;
- `QUALNEXA_NOTIFICATIONS_ALLOW_ANY_HOST=true` desactiva la lista blanca, pero no el `https`;
- no se siguen redirecciones (`redirect: "manual"`).

**Exposición:** la URL nunca sale en respuestas (`hint`: host + `…` + 4 últimos caracteres) ni en logs.

**Edición:** editar un canal sin cambiar la URL la conserva; para cambiarla se escribe una nueva, igual que con los secretos de Settings.

### 9. API (todas `requireAdmin`)

- **Canales:** `GET/POST /api/notifications/channels`, `PATCH/DELETE /api/notifications/channels/:id` y `POST /api/notifications/channels/:id/test`.
- **Reglas:** `GET/POST /api/notifications/rules` y `PATCH/DELETE /api/notifications/rules/:id`.
- **Histórico:** `GET /api/notifications/deliveries?status&limit`.

### 10. Frontend

**Settings → Notifications** (solo `ADMIN`), en tres bloques:
- **Canales:** tarjetas con el icono del tipo, nombre, pista de la URL o los destinatarios, interruptor activo, "Send test", editar y borrar.
- **Reglas:** lista; el editor tiene chips de eventos, umbral cuando se elige caída de pass rate, filtros (proyectos con selector múltiple; entornos y ramas como etiquetas, con valores sugeridos de `/api/executions/facets`), origen, canales e interruptor de IA.
- **Envíos recientes:** tabla compacta con estado coloreado y etiqueta, enlace a la ejecución y error desplegable.

## Risks / Trade-offs

- **Avisos perdidos si el backend se cae** justo después de terminar una ejecución: no hay cola persistente. Para el MVP es aceptable; una tabla "outbox" lo resolvería.
- **Mensajes de fallo que lleven datos sensibles:** se recortan, pasan por la redacción de secretos existente y van solo a canales que configura un `ADMIN`.
- **Teams cambia formatos y caducidad de webhooks** (los conectores clásicos se retiran). Se usa tarjeta adaptativa, válida para Workflows; el error del proveedor se ve en el histórico.
- **Coste de detección:** leer 14 días de ejecuciones de un proyecto en cada ejecución terminada. Es pequeño hoy y se mide en el E2E.
