# Proposal

## Why

Las ejecuciones ya se guardan en disco, y la interfaz (secciones History, Executions y Reports, más el panel de ejecuciones de cada proyecto, traídos de la rama `feature/execution-lifecycle-runs-fix`) ya las muestra. Pero tiene tres carencias:

- La API solo ofrece la lista completa (`GET /api/executions/jobs`, sin filtros ni paginación).
- Ninguna vista dice qué se ejecutó (todos, un tag, una feature o un scenario), porque la ejecución no lo guarda.
- Desde que el `status` de cada ejecución es el canónico (PASSED, FAILED, ERROR…), el filtro de estado del panel de ejecuciones del proyecto ya no encuentra nada al elegir "COMPLETED".

Es el paso 4 del roadmap E2E: un histórico consultable y fiable sobre el que construir las métricas.

## What Changes

- Nuevo `GET /api/executions`:
  - Lista ejecuciones de la más reciente a la más antigua.
  - Se puede filtrar por proyecto y por uno o varios estados.
  - Pagina con un cursor estable.
- Cada ejecución guarda qué se seleccionó al lanzarla y cuántos tests se planificaron. Las ejecuciones antiguas se muestran como "selección no registrada".
- Sección **History** del sidebar:
  - Usa el endpoint paginado, con filtros por proyecto y estado y "Load more".
  - Cada fila muestra qué se ejecutó y los totales de resultado.
- **Panel de ejecuciones del detalle de proyecto:**
  - Muestra qué se ejecutó en cada fila.
  - Su filtro de estado usa los estados canónicos.
- Fuera de alcance:
  - Executions, Reports, el detalle de reporte y el Dashboard siguen con la lista completa (`GET /api/executions/jobs`).
  - Métricas agregadas nuevas, borrado y retención de ejecuciones, y comparación entre ejecuciones.

## Capabilities

### New Capabilities

- `execution-history`: consulta del histórico de ejecuciones (filtros, orden, paginación, datos de cada entrada, selección registrada) y su presentación en History y en el panel de ejecuciones del proyecto.

### Modified Capabilities

<!-- Ninguna: el registro de la selección se especifica dentro de execution-history. -->

## Impact

- Backend:
  - `core/execution/model.ts`: `ExecutionJob.selection`, `plannedTestCount` y los tipos `ExecutionSummary` y `ExecutionListPage`.
  - `core/execution/execution-store.ts`: `listExecutions` con paginación keyset.
  - `core/execution/execution-service.ts`: registra la selección al crear la ejecución.
  - `api/execution-routes.ts`: `GET /api/executions`.
- Frontend:
  - `App.tsx`: `HistorySection` con su propia carga paginada y filtros.
  - `components/ProjectDetailsPage.tsx`: selección por fila y filtro de estado canónico.
  - `lib/execution-format.ts` (nuevo): describe la selección y formatea la duración.
  - `types/execution-job.ts`.
- Sin migración de esquema: los filtros usan columnas existentes (`project_id`, `status`, `created_at`) y el índice `(project_id, created_at)`.
