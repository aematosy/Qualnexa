# Design

## Context

- La tabla `executions` ya tiene `project_id`, `status`, `trigger`, `created_at`, `started_at`, `finished_at` y `data` (JSON del job), más el índice `(project_id, created_at)`.
- `created_at` se fija en el primer `INSERT` y no cambia en los `UPSERT` posteriores.
- Cada cambio de estado se escribe en disco de inmediato, así que la columna `status` está siempre al día; solo los logs se escriben cada ≤2 s, y no forman parte del listado.
- El job no guarda la selección del plan: el plan vive en memoria y se pierde.
- Frontend (rama del usuario, ya fusionada):
  - `App.tsx` tiene las secciones Dashboard, Projects, Executions, Environments, History, Reports (con detalle) y Settings.
  - Todas comparten `jobHistory`, cargado entero con `GET /api/executions/jobs` (`listExecutionJobs`, las 500 más recientes).
  - `HistorySection` lista ese array sin filtros ni paginación.
  - `ProjectDetailsPage` recibe `runs` (el mismo array) y filtra, ordena y pagina en cliente. Su filtro de estado compara `run.status` con COMPLETED, ERROR, RUNNING, QUEUED y CANCELLED, valores que ya no coinciden con el `status` canónico.
  - `ExecutionJobDialog` muestra cualquier ejecución por `id` con sus logs.

## Goals / Non-Goals

**Goals:**
- Un listado estable y paginado que sirva a History y a las métricas futuras.
- Mejorar las pantallas existentes sin crear otras nuevas que las dupliquen.

**Non-Goals:**
- Migrar Executions, Reports, el detalle de reporte o el Dashboard al endpoint paginado.
- Métricas agregadas, borrado, retención y comparación de ejecuciones.

## Decisions

**1. Paginación por cursor (keyset) sobre `(created_at DESC, id DESC)`.**
- El cursor es `base64url(JSON {createdAt, id})` y la siguiente página es `WHERE (created_at < ?) OR (created_at = ? AND id < ?)`.
- Con este cursor, las ejecuciones nuevas no desplazan las páginas siguientes.
- Descartado `offset`: repite o salta entradas cuando se crean ejecuciones nuevas mientras se pagina.
- Se pide `limit + 1` filas para saber si hay más.

**2. El resumen se construye en el store** (`listExecutions(filters, cursor, limit)` → `ExecutionSummary[]`).
- Parte del JSON `data` más la columna `created_at`.
- Omite campos pesados y devuelve `artifactCount` en lugar de la lista de artifacts.
- Los filtros de proyecto y estado se aplican en SQL. Con proyecto, el filtro aprovecha el índice existente; sin él, el orden se resuelve sobre la tabla, suficiente para el volumen actual.

**3. Selección registrada al crear la ejecución.**
- `ExecutionService.createJob` copia `plan.selection` y `plan.testCount` en `job.selection` y `job.plannedTestCount`. Ambos campos son opcionales: las ejecuciones antiguas no los tienen.
- Descartado persistir los planes: son de vida corta y bastan la selección y el conteo.

**4. Endpoint** `GET /api/executions?projectId=&status=…&limit=&cursor=`.
- Se valida con zod: `status` repetible y dentro de los 7 estados, `limit` entre 1 y 200 (50 por defecto), y `cursor` decodificable (si no, `400`).
- Respuesta: `{ items, nextCursor }`, con `nextCursor` ausente cuando no hay más.

**5. History usa su propia carga paginada; el resto sigue con `jobHistory`.**
- `HistorySection` deja de recibir `jobs` y gestiona su estado: filtros por proyecto (la lista de proyectos) y por estado (chips con los estados canónicos), la primera página de `GET /api/executions` (25 entradas) y "Load more" con `nextCursor`.
- Mientras haya filas `QUEUED` o `RUNNING` visibles se refresca cada 5 s; también al cerrar el diálogo de una ejecución.
- Las filas mantienen el estilo actual de la sección y añaden qué se ejecutó (`describeSelection`) y los totales de resultado. El pill usa `JobStatusPill`, que ya entiende los estados canónicos.
- Descartado migrar todas las secciones al endpoint paginado: Executions y Dashboard agregan sobre la lista completa, y cambiarlo es trabajo de métricas, no de histórico.

**6. Panel de ejecuciones del proyecto.**
- El filtro de estado ofrece los 7 estados canónicos y compara con `run.status`.
- Cada fila muestra `describeSelection(run.selection)`.
- Sigue filtrando y paginando en cliente sobre `runs` (que ya incluye `selection` porque viene del job).

**7. `describeSelection` y `formatDuration` en `lib/execution-format.ts`** son funciones puras con tests (`node --test`), compartidas por History y el panel del proyecto:
- `ALL` → "All tests";
- `CONTAINER` → nombre del archivo;
- `TESTS` → `archivo:línea` si es uno, o "N tests";
- `LABELS` → los tags unidos con "or"/"and", más " in archivo" si hay contenedor;
- sin selección → "Selection not recorded".

## Risks / Trade-offs

- [Sin filtro de proyecto, ordenar por `created_at` recorre toda la tabla] → Aceptable con cientos o miles de filas. Si crece, se añade un índice `(created_at, id)` en una migración.
- [`created_at` es texto ISO] → Ordena bien porque todas las fechas se escriben con `toISOString()` (UTC y con el mismo formato).
- [Refrescar cada 5 s con ejecuciones activas] → Solo las filas cargadas y solo mientras haya activas.
- [El detalle de reporte (`REPORT_DETAIL`) busca la ejecución en `jobHistory`, que solo contiene las 500 más recientes] → Una ejecución más antigua abierta desde History no tendría detalle de reporte. Hoy no ocurre con el volumen actual. Si llega a pasar, el detalle deberá pedir la ejecución por `GET /api/executions/jobs/:id` (otro change).
- [History y las demás secciones usan fuentes distintas] → Ambas leen la misma tabla, así que solo difieren en el momento de la carga. History se recarga con sus filtros y al cerrar el diálogo.
