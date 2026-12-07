# Tasks

## 1. Backend

- [x] 1.1 `core/analytics/test-identity.ts` (identidad `catalog:`/`name:` y su `testKey`) usada por Reports y `quality-data.ts`; consulta de ejecuciones por proyecto y periodo en `execution-store` (tests).
- [x] 1.2 `core/analytics/test-history.ts`: línea de tiempo, estadísticas (pass rate, flaky, flip rate, media, p95, racha, primera vez, último fallo/éxito), desglose por entorno y rama, fallos agrupados por firma; `testHistory()` de la IA delega en él (tests con ejecuciones locales y CI).
- [x] 1.3 `core/analytics/comparison-analytics.ts`: valores por dimensión con pass rate diario, "sin entorno"/"sin rama", KPIs de dos lados y su diferencia, veredictos en el orden de la spec, contadores y orden por gravedad (tests de cada veredicto).
- [x] 1.4 Rutas `GET /api/analytics/comparison` y `GET /api/analytics/test-history` con zod (400 si A = B o parámetros inválidos) y `testKey` en los tests que devuelven Dashboard y Reports (tests de rutas).

## 2. Frontend

- [x] 2.1 `TestHistoryPanel` (panel lateral: KPIs, tira de estados, desglose por entorno/rama, fallos agrupados, ejecuciones con enlace) y accesos desde el detalle del reporte y los paneles del Dashboard.
- [x] 2.2 Sección `Compare`: filtros, tabla de valores con tendencia, selección A → B, KPIs enfrentados, tabla de tests con veredictos filtrables y acceso al histórico.
- [x] 2.3 Detalle de ejecución por enlace directo: carga bajo demanda en `ReportDetailSection` (cargando / no existe / encontrada).

## 3. Validación y documentación

- [x] 3.1 Typecheck, tests de backend y frontend, build y `openspec validate --all --strict`.
- [x] 3.2 E2E real: nueva sección `compare` en `e2e/full_e2e.py` (publicar desde CI el mismo proyecto en dos entornos y dos ramas con resultados distintos y comprobar valores, veredictos Regresión/Mejora/Solo en B, histórico de un test con local + CI, flip rate y desglose, 400 con A = B); el resto de secciones siguen OK; revisión visual de Compare, el panel de histórico y un enlace directo a una ejecución.
- [x] 3.3 CONTEXTO.md (fase 3 hecha, limitaciones, decisiones y bitácora).
