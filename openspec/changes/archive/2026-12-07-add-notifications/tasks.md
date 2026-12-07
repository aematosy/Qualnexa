# Tasks

## 1. Backend

- [x] 1.1 Migración 6 (`notification_channels`, `notification_rules`, `notification_deliveries`) y stores con webhooks cifrados, pista sin URL y poda del histórico (tests de base de datos y de store).
- [x] 1.2 `execution-events` y emisión desde `ExecutionService` (fin normal y error) e `IngestionService` (publicación nueva, no duplicados); nunca desde la recuperación al arrancar (tests).
- [x] 1.3 `event-detector`: ejecución fallida, regresión, recuperado, nuevo test inestable y pass rate de 7 días antes/después, por ámbito entorno + rama (tests con ejecuciones construidas).
- [x] 1.4 Coincidencia de reglas (proyecto, entorno, rama con comodín, origen, umbral) y validación de reglas y canales (lista blanca de hosts HTTPS, `ALLOW_ANY_HOST`) (tests).
- [x] 1.5 Formateadores Slack (bloques), Teams (tarjeta adaptativa) y email, con escape y redacción (tests de payload).
- [x] 1.6 Dispatcher: deduplicación 6 h, reintentos 2/10/30 s con `Retry-After`, timeout, sin redirecciones, registro de envíos; seguimiento de IA (triage, sondeo, `AI_FOLLOW_UP` o `SKIPPED`) (tests con `fetch` simulado).
- [x] 1.7 Rutas `api/notification-routes.ts` solo `ADMIN` (CRUD, prueba de canal, histórico); registro en `server.ts` del servicio y el listener (tests de rutas: 403 de MEMBER, 400 por URL no permitida, URL nunca en respuestas).

## 2. Frontend

- [x] 2.1 Settings → Notifications: canales (crear/editar/probar/activar/borrar), reglas (editor con eventos, umbral, filtros con valores sugeridos, canales, IA) y envíos recientes.

## 3. Validación y documentación

- [x] 3.1 Typecheck, tests de backend y frontend, build y `openspec validate --all --strict`.
- [x] 3.2 E2E real: sección `notifications` en `e2e/full_e2e.py` con un receptor HTTP local (`ALLOW_ANY_HOST` solo en el backend de prueba) que capture los payloads de Slack y Teams. Comprobar:
  - ejecución fallida, regresión, recuperado, nuevo inestable y caída de pass rate con publicaciones CI controladas;
  - deduplicación, reintento ante 500 y fallo ante 404;
  - email en el buzón de desarrollo y seguimiento de IA con Ollama;
  - 403 para MEMBER, 400 para URL no permitida;
  - que la URL no aparece en respuestas ni logs;
  - revisión visual de la pestaña.
- [x] 3.3 CONTEXTO.md (fase 4, configuración de Slack/Teams, limitaciones, decisiones y bitácora).
