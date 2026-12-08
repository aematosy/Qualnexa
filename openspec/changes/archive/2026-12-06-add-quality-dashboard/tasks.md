# Tasks

## 1. Backend

- [x] 1.1 `listExecutionsCreatedSince(sinceIso)` en `execution-store.ts` (activas desde memoria). Verificar con un test del store.
- [x] 1.2 `core/analytics/dashboard-analytics.ts` con KPIs y periodo anterior, serie diaria local, salud por proyecto, tests con más fallos, inestables, categorías, activas y recientes. Verificar con `dashboard-analytics.test.ts` (tasas, `null` sin datos, días vacíos, zona horaria, agrupación por `catalogTestId`, inestables, proyecto sin ejecuciones).
- [x] 1.3 `GET /api/analytics/dashboard` en `api/analytics-routes.ts` con validación zod (`days` 7/14/30, `tzOffsetMinutes`) y registro en `server.ts`. Verificar con curl contra un backend temporal.

## 2. Frontend

- [x] 2.1 Tipos `types/analytics.ts` y helpers de formato (porcentajes, variaciones) con tests.
- [x] 2.2 Componentes de gráfico SVG en `components/dashboard/` (columnas apiladas con tooltip y leyenda, donut, sparkline, barra de tasa) en claro y oscuro.
- [x] 2.3 Nuevo `DashboardSection`: selector de periodo, franja de ejecuciones activas, KPIs con variación, tendencia diaria, distribución y categorías, salud por proyecto, tests con más fallos e inestables, actividad reciente, catálogo; navegación a proyecto, reporte y ejecución; refresco automático; estados de carga, error y vacío. Verificar con `npm run build`.

## 3. Validación

- [x] 3.1 Typecheck y tests de backend, build y tests de frontend, `npx openspec validate --all --strict`.
- [x] 3.2 Verificación real: backend temporal con ejecuciones reales de las demos (pasadas, fallidas, una cancelada) y el Dashboard en el navegador, en claro y oscuro, comprobando que las cifras coinciden con el histórico y que la navegación funciona.
- [x] 3.3 Actualizar `CONTEXTO.md`.

## Workflow follow-up

- Archivar el change (nueva spec `quality-analytics`), bitácora 1.0.0 y commit.
