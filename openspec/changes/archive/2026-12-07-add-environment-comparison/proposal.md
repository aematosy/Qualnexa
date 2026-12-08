# Proposal

## Why

Con la ingesta CI (fase 2), Qualnexa ya guarda la rama y el entorno de cada ejecución, pero no hay forma de responder las preguntas para las que se guardan:
- ¿qué falla en `staging` que no falla en `qa`?
- ¿qué ha roto esta rama respecto a `main`?
- ¿desde cuándo falla este test, y en qué entornos?

Hoy el histórico de un test solo lo usa internamente la IA (últimas 10 ejecuciones) y no se ve en ninguna pantalla.

Además, abrir directamente el enlace de una ejecución (desde Integrations, un correo o un pipeline) muestra "Run not found" si no está entre las 500 cargadas al abrir la aplicación.

## What Changes

- **Nueva sección "Compare"** (comparación de entornos y ramas):
  - **Vista general por dimensión** (entorno o rama), filtrable por proyecto y periodo (7/14/30/60 días): por cada valor, ejecuciones, pass rate, duración media, último estado y una mini-tendencia diaria.
  - **Comparación A → B** de dos valores (p. ej. `qa` → `staging` o `main` → `feature/x`):
    - KPIs lado a lado y su diferencia;
    - una tabla de tests con veredicto: **Regresión** (pasa en A, falla en B), **Mejora**, **Falla en ambos**, **Inestable**, **Más lento** (≥1,5× y ≥500 ms) y **Solo en A / Solo en B**, con su último estado, pass rate y duración en cada lado;
    - tests ordenados por gravedad, con contadores por veredicto y filtro.
  - **Ejecuciones sin entorno o sin rama:** las ejecuciones sin entorno o sin rama aparecen como "sin entorno" / "sin rama", para poder comparar ejecuciones locales contra CI.
- **Histórico por test** (panel "Test history"), que se abre desde:
  - el detalle de un reporte;
  - los paneles de tests que fallan e inestables del Dashboard;
  - la tabla de Compare.

  Muestra:
  - la línea de tiempo de resultados en ejecuciones locales y de CI, con fecha, estado, duración, origen (manual/CI, proveedor), rama, entorno y mensaje de fallo, enlazando a cada ejecución;
  - estadísticas: ejecuciones, pass rate, veces marcado flaky, tasa de cambios de estado (flip rate), duración media y p95, primera vez visto, último fallo, último éxito y racha actual;
  - desglose por entorno y por rama;
  - agrupación de los mensajes de fallo repetidos.
- **Corrección de "Run not found":** si la ejecución no está en la lista cargada, el detalle la pide al backend; solo muestra "no encontrada" si de verdad no existe.

## Capabilities

### New Capabilities

- `environment-comparison`: vista general de calidad por entorno o rama y comparación entre dos entornos o ramas con veredicto por test.
- `test-history`: histórico de un test a través de todas sus ejecuciones (locales y CI), con estadísticas de estabilidad y desglose por entorno y rama.

### Modified Capabilities

- `execution-history`: nuevo requisito "Detalle de una ejecución por enlace directo" (abrir el reporte de cualquier ejecución existente por su URL).

## Impact

- **Backend:**
  - nuevo módulo `core/analytics/comparison-analytics.ts` y `core/analytics/test-history.ts`;
  - rutas `GET /api/analytics/comparison` y `GET /api/analytics/test-history`;
  - consulta en `execution-store` de ejecuciones con resultado por proyecto y periodo (sin tablas nuevas).
- **Frontend:**
  - sección `Compare` en la barra lateral (`components/compare/`);
  - componente `TestHistoryPanel` reutilizable;
  - accesos desde el reporte, el Dashboard y Compare;
  - carga bajo demanda de una ejecución en `ReportDetailSection`.
- **Sin migración de base de datos ni dependencias nuevas.** Los cálculos se hacen al leer, sobre las ejecuciones guardadas (con límite de periodo), igual que el Dashboard.
- **E2E:** nueva sección `compare` en `e2e/full_e2e.py`.
