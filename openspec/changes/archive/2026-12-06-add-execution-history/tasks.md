# Tasks

## 1. Backend (implementado antes de la fusión, guardado en `stash@{0}`)

- [x] 1.1 Recuperar del stash `selection` y `plannedTestCount` en `ExecutionJob` y su registro en `ExecutionService.createJob`, adaptados al modelo fusionado; verificar con el test de que una ejecución creada desde un plan `LABELS` los conserva tras reabrir la base
- [x] 1.2 Recuperar `ExecutionSummary`, `ExecutionListPage` y `listExecutions` (keyset `(created_at DESC, id DESC)`, cursor opaco, filtros por proyecto y estados) en `execution-store.ts`, junto con los estados derivados y los resultados normalizados de la fusión; verificar con los tests de orden, filtros, páginas sin repetidos ni saltos, empates y ausencia de logs
- [x] 1.3 Recuperar `GET /api/executions` con validación zod (`status` repetible, `limit` 1–200 por defecto 50, `cursor` inválido → 400); verificar con el E2E del grupo 3

## 2. Frontend

- [x] 2.1 Recuperar `lib/execution-format.ts` (`describeSelection`, `formatDuration`) con sus tests y los tipos `ExecutionSummary`, `ExecutionListPage` y `selection`/`plannedTestCount` en `types/execution-job.ts`; verificar con `npm --prefix frontend test`
- [x] 2.2 `HistorySection` con carga propia de `GET /api/executions`: filtros por proyecto y estados canónicos, "Load more" con `nextCursor`, refresco cada 5 s solo con ejecuciones activas visibles y al cerrar el diálogo, y filas con qué se ejecutó y totales de resultado, sin datos simulados; verificar con `npm --prefix frontend run build`
- [x] 2.3 Panel de ejecuciones de `ProjectDetailsPage`: filtro de estado con los 7 estados canónicos comparando `run.status`, y selección descrita en cada fila; verificar con build
- [x] 2.4 Comprobar que no queda ninguna página ni componente duplicado del stash (`ExecutionsPage`, `ExecutionHistoryList`, panel de "últimas 10" en el detalle de proyecto) y que el sidebar sigue usando la navegación del usuario

## 3. Verificación

- [x] 3.1 E2E del listado contra el backend real con un `QUALNEXA_DATA_DIR` temporal: orden, filtros, paginación con ejecuciones creadas entre páginas, ejecución `RUNNING` visible, sin logs, selección y tests planificados registrados, 400 en parámetros inválidos
- [x] 3.2 Verificar en el navegador:
  - History: filtros por proyecto y estado, "Load more", columna de selección, y abrir una ejecución con sus logs.
  - Detalle de proyecto: el filtro `FAILED`/`PASSED` muestra las ejecuciones correctas y la selección aparece por fila.
  - Las 7 secciones del sidebar siguen cargando sin errores en consola.
- [x] 3.3 Ejecutar `npm --prefix backend test`, `npm --prefix backend run typecheck`, `npm --prefix frontend test`, `npm --prefix frontend run build`, `npx openspec validate --all --strict` y las E2E de estados, JDK, persistencia y logs

## Workflow follow-up

- Descartar `stash@{0}` una vez recuperado lo necesario.
- Archivar el change y actualizar `CONTEXTO.md` (roadmap paso 4, bitácora 0.6.0).
