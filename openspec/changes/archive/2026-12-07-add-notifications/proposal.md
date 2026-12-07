# Proposal

## Why

Qualnexa ya sabe cuándo algo se rompe:
- ejecuciones que fallan;
- regresiones entre ejecuciones;
- tests inestables;
- caídas de pass rate.

Pero solo lo cuenta a quien abre la aplicación. Los equipos viven en Slack, Teams y el correo, y una regresión publicada desde CI a las 3 de la madrugada no debería esperar a que alguien mire el Dashboard. La fase 4 lleva esas señales, con contexto y opcionalmente con el diagnóstico de la IA, a donde está el equipo.

## What Changes

- **Canales de notificación** (solo `ADMIN`, en Settings → Notifications):
  - **Slack:** incoming webhook.
  - **Microsoft Teams:** webhook de Workflows o de conector, con tarjeta adaptativa.
  - **Email:** lista de destinatarios; usa el correo ya configurado (Resend o buzón de desarrollo).
  - **Seguridad:** las URLs de webhook son secretas. Se guardan cifradas y solo se muestran el host y los últimos caracteres.
  - **Prueba:** cada canal tiene un botón "Send test".
- **Reglas** (qué avisar, de qué y a quién). Una regla combina:
  - **eventos:**
    - **Ejecución fallida:** `FAILED`, `ERROR` o `TIMEOUT`.
    - **Regresión:** tests que pasaban en la ejecución anterior del mismo proyecto, entorno y rama, y ahora fallan.
    - **Nuevo test inestable:** un test que empieza a alternar resultados.
    - **Caída de pass rate:** el pass rate de 7 días del proyecto cruza hacia abajo un umbral configurable.
    - **Recuperado:** vuelve a pasar tras fallar.
  - **filtros:** proyectos, entornos y ramas, con comodín `release/*`, y origen (local, CI o ambos);
  - **canales destino;**
  - **opción "Incluir análisis de IA".**
- **Evaluación automática** al terminar cada ejecución, local o publicada desde CI. Es asíncrona y nunca retrasa ni rompe la ejecución.
- **Mensajes con contexto:**
  - proyecto, estado, entorno, rama, commit y proveedor de CI;
  - resumen de tests y hasta 5 tests afectados con su mensaje de fallo;
  - enlace al reporte en Qualnexa y, si existe, al pipeline.
- **Análisis de IA opcional:** el aviso sale al momento; cuando termina el triage de la ejecución, se envía un segundo mensaje con veredicto, causa probable y corrección sugerida. Si no hay proveedor de IA, el aviso sale sin análisis.
- **Sin spam:**
  - el mismo aviso (regla, canal, evento, proyecto, entorno, rama y los mismos tests) no se repite en 6 horas;
  - la caída de pass rate avisa solo al cruzar el umbral, no en cada ejecución por debajo.
- **Histórico de envíos:** fecha, regla, canal, evento, ejecución, estado (enviado, fallido o suprimido por duplicado) y error del proveedor. Los envíos fallidos se reintentan 3 veces.

## Capabilities

### New Capabilities

- `notifications`: canales (Slack, Teams, email), reglas por evento y filtros, detección de eventos al terminar una ejecución, mensajes con contexto y análisis de IA opcional, deduplicación, reintentos e histórico de envíos.

### Modified Capabilities

(ninguna: las ejecuciones locales y la ingesta CI no cambian su comportamiento; solo avisan al terminar)

## Impact

- **Backend:**
  - módulo `core/notifications/`: store de canales, reglas y envíos; detector de eventos; formateadores Slack, Teams y email; dispatcher con reintentos y deduplicación;
  - un emisor `execution-events` al que avisan `ExecutionService` e `IngestionService` cuando una ejecución termina;
  - rutas `api/notification-routes.ts` (solo `ADMIN`);
  - migración 6: `notification_channels`, `notification_rules`, `notification_deliveries`.
- **Reutiliza** el cifrado de secretos de Settings, el mailer y el triage de la IA (`AiService.startExecutionTriage`).
- **Frontend:** pestaña "Notifications" en Settings (canales, reglas, histórico) para `ADMIN`.
- **Seguridad:** solo se aceptan webhooks HTTPS de hosts conocidos de Slack y Microsoft, salvo `QUALNEXA_NOTIFICATIONS_ALLOW_ANY_HOST=true`, para que la URL de un webhook no sirva para hacer peticiones a la red interna. Las URLs nunca aparecen en logs ni en respuestas.
- **Sin dependencias nuevas:** HTTP con `fetch`.
