# Proposal

## Why

El Dashboard solo muestra conteos del catálogo (proyectos, contenedores, tests, etiquetas) y dos accesos directos: no dice nada de la calidad. Con ejecuciones persistidas y resultados por test enlazados al catálogo, Qualnexa ya tiene los datos reales para responder de un vistazo qué está pasando ahora, cómo evoluciona la estabilidad, qué proyectos y qué tests fallan y dónde mirar primero (CLAUDE.md §16 y §19).

## What Changes

- Nuevo endpoint `GET /api/analytics/dashboard?days=7|14|30&tzOffsetMinutes=…` que calcula en el backend, a partir de las ejecuciones almacenadas:
  - KPIs del periodo y su variación frente al periodo anterior: ejecuciones, pass rate, failure rate, error rate (técnico: `ERROR` + `TIMEOUT`), tests ejecutados, pass rate de tests, duración media.
  - Serie diaria por estado (`PASSED`, `FAILED`, `ERROR`/`TIMEOUT`, `CANCELLED`) y tests pasados/fallidos por día, en la zona horaria del cliente.
  - Ejecuciones activas (`RUNNING`, `QUEUED`).
  - Salud por proyecto: pass rate, últimas ejecuciones, última ejecución, duración media, tests del catálogo; incluye proyectos sin ejecuciones.
  - Tests que más fallan y tests inestables (pasan y fallan en el periodo, o `FLAKY`), agrupados por `catalogTestId` cuando existe.
  - Fallos por categoría y ejecuciones recientes.
- Dashboard rediseñado que consume solo ese endpoint y el catálogo: selector de periodo, franja "en vivo" de ejecuciones activas, KPIs con variación y sparkline, gráfico diario apilado por estado con tooltip y leyenda, distribución de estados y categorías de fallo, tabla de salud por proyecto, top de tests fallidos e inestables y actividad reciente, con navegación al proyecto, al reporte o a la ejecución. Refresco automático (rápido si hay ejecuciones activas). Estados vacíos claros, sin datos simulados.

## Capabilities

### New Capabilities

- `quality-analytics`: métricas de calidad agregadas a partir del histórico real de ejecuciones (dashboard).

### Modified Capabilities

(ninguna)

## Impact

- Backend: `core/analytics/dashboard-analytics.ts` (cálculo puro, con tests), lectura de ejecuciones por fecha en `execution-store.ts`, `api/analytics-routes.ts` y registro en `server.ts`.
- Frontend: `types/analytics.ts`, `components/dashboard/*` (secciones y gráficos SVG propios, sin librerías nuevas) y `DashboardSection` en `App.tsx`.
- Sin cambios de persistencia ni de APIs existentes.
