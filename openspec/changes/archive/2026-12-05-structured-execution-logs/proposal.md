# Proposal

## Why

Los logs de una ejecución son hoy dos strings sueltos (`stdout` y `stderr`) sin timestamps, sin los mensajes del runner ni los cambios de estado. Además, el frontend recibe el job completo con todos sus logs en cada consulta (cada 1,2 s), lo que crece sin límite en ejecuciones largas y verbosas. Es el paso 3 del roadmap E2E y la base para diagnosticar ejecuciones y, más adelante, analizarlas.

## What Changes

- Los logs de una ejecución pasan a ser una secuencia ordenada de entradas, cada una con número de secuencia, timestamp, stream (`stdout`, `stderr` o `system`) y una línea de texto.
- Qualnexa añade al log sus propios mensajes (`system`): ejecución en cola, comando resuelto, JDK usada, proceso iniciado, cancelación solicitada, timeout alcanzado, código de salida, resumen de resultados y estado final.
- Nuevo endpoint `GET /api/executions/jobs/:id/logs?after=<seq>&limit=<n>` para leer solo las entradas nuevas.
- **BREAKING (API):** `GET /api/executions/jobs/:id` deja de incluir `stdout` y `stderr`; los logs solo se leen por el endpoint nuevo. El único cliente (el frontend) se actualiza en este mismo cambio.
- El frontend muestra los logs incrementalmente, con hora por línea y color por stream.
- Las ejecuciones ya guardadas se migran: sus `stdout`/`stderr` se convierten en entradas.
- Límite de tamaño por ejecución para que un proceso muy verboso no agote memoria ni disco.
- Fuera de alcance: SSE/WebSockets (se mantiene el polling), búsqueda o filtrado de logs, enmascarar secretos que el propio proceso imprima.

## Capabilities

### New Capabilities

<!-- Ninguna: los logs son parte del ciclo de vida de la ejecución. -->

### Modified Capabilities

- `execution-lifecycle`: el requisito "Logs de la ejecución" pasa a describir entradas estructuradas, mensajes del runner y consulta incremental; el requisito "Persistencia de ejecuciones" deja de incluir los logs en la consulta de la ejecución.

## Impact

- Backend: `core/execution/model.ts` (tipos de entrada de log; `ExecutionJob` sin `stdout`/`stderr`), `core/execution/execution-store.ts`, nuevo store/separador de líneas de log, `core/execution/execution-service.ts` (mensajes del runner), `api/execution-routes.ts` (endpoint nuevo), `infrastructure/persistence/database.ts` (migración v2).
- Frontend: `components/ExecutionJobDialog.tsx`, `types/execution-job.ts`.
- API: endpoint nuevo y campos eliminados de `GET /api/executions/jobs/:id`.
- Datos: migración de esquema v1 → v2 con conversión de logs existentes.
