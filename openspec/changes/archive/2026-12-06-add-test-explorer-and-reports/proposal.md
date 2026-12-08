# Proposal

## Why

Al revisar la UI con proyectos reales:
- No se podía leer un scenario ni el código de un test desde Qualnexa, ni elegir qué filas de datos (Examples) ejecutar.
- Serenity agregaba en su reporte resultados de ejecuciones anteriores (se ejecutaba 1 scenario y el reporte mostraba 2).
- Todos los ZIP de reporte se descargaban como `reports.zip`.
- La página Reports mostraba barras sin información útil.

## What Changes

- **Explorador de tests**: cada test del árbol se despliega para ver su código. Para Gherkin: el scenario resaltado, con sus tags, su Background y sus Examples. Para Playwright, el bloque `test(...)`, y para Pytest, la función con sus decoradores. Nuevo endpoint `GET /api/projects/:id/tests/source?testId=`. El árbol usa el vocabulario de cada framework (Feature/Scenario, Spec/Test…).
- **Preparar datos**: las filas de Examples en línea se pueden elegir y ejecutar solas. La selección `TESTS` admite `exampleLines` por test: el plan crea una ejecución planificada por fila, el framework la selecciona por su línea y el resultado se enlaza con el scenario. En Karate, varias líneas de un feature se agrupan en `feature:16:17`. Los Examples que vienen de un CSV se muestran como vista previa y se ejecutan juntos.
- **Serenity aislado**: `-Dserenity.outputDirectory=<reports de la ejecución>/serenity`. El reporte y su ZIP solo contienen esa ejecución.
- **Nombre del ZIP**: `<proyecto>_<ddmmyy>_<hhmm>.zip`, con la hora local de inicio.
- **Reports rediseñado**: endpoint `GET /api/analytics/reports` con filtros por periodo, proyecto y estados. Muestra KPIs de tests, tests por día por resultado, pass rate por framework, análisis de fallos agrupados por patrón de mensaje, tests más lentos y una tabla de ejecuciones con orden, búsqueda y descarga directa del ZIP.

## Capabilities

### New Capabilities

- `test-explorer`: consulta del código fuente de los tests del catálogo y de sus datos de Examples.

### Modified Capabilities

- `framework-execution`: nuevo requisito "Filas de Examples elegidas" y "Reporte de Serenity por ejecución".
- `execution-lifecycle`: "Artifacts de la ejecución" añade el nombre del ZIP.
- `quality-analytics`: nuevo requisito "Análisis de reports".

## Impact

- Backend:
  - `adapters/source/test-source-reader.ts` y `api/test-source-routes.ts`.
  - `core/analytics/reports-analytics.ts` y `analytics-routes.ts`.
  - Planificador (`exampleLines`).
  - Karate: `karate-path-utils.ts` y el linker de resultados.
  - Linker de Cucumber.
  - Providers de Maven y Gradle (propiedades de reporte).
  - `artifact-harvester.ts` y `execution-service.ts`.
- Frontend:
  - `TestSourceView`, `TestTreePanel` y `ProjectDetailsPage`.
  - `components/reports/ReportsView.tsx`, que sustituye a la sección anterior.
  - `lib/syntax-highlight.ts` y el gráfico apilado genérico.
