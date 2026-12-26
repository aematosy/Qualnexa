# Proposal

## Why

Qualnexa puede mostrar una ejecución en verde sin que los tests hayan pasado. El parser JUnit solo reconoce un `<failure>` o `<error>` si tiene atributos y aparece una vez: con solo texto, vacío o repetido, el test cuenta como `PASSED`; tampoco lee suites anidadas. Además, un proceso con exit code 0 sin ningún reporte termina en `PASSED`. Ambos casos falsean el pass rate, y en la ingesta CI no hay exit code que los delate.

## What Changes

- El parser JUnit considera fallido todo test con `<failure>` o `<error>`, en cualquier forma, y lee las suites anidadas sin duplicar totales.
- Nuevo estado canónico `NO_RESULTS` (ciclo de vida `COMPLETED`): proceso con exit code 0 sin resultados o con un reporte de 0 tests. **BREAKING** (menor): esos casos eran `PASSED` y `ERROR`.
- Las `NO_RESULTS` no cuentan en las tasas del Dashboard ni de Compare; se muestran aparte y se pueden filtrar.
- Las alertas no cambian: un reporte con 0 tests sigue avisando y un comando sin reporte sigue sin avisar.

## Capabilities

### New Capabilities

(ninguna)

### Modified Capabilities

- `execution-lifecycle`: estado `NO_RESULTS` y lectura de fallos en JUnit XML.
- `ci-ingestion`: reportes legibles con 0 tests.
- `quality-analytics`, `environment-comparison`: `NO_RESULTS` fuera de las tasas.
- `execution-history`: filtro por `NO_RESULTS`.
- `notifications`: cuándo avisa una `NO_RESULTS`.

## Impact

- Backend: `results/junit-xml-results-parser.ts`, `core/execution`, `core/ingestion`, `core/analytics`, `core/notifications` y los filtros de estado de la API.
- Frontend: etiquetas, filtros y gráficos de estado.
- Sin migración: las ejecuciones ya guardadas conservan su estado.
- Fuera de alcance: las ejecuciones con todos los tests omitidos siguen en `PASSED`.
