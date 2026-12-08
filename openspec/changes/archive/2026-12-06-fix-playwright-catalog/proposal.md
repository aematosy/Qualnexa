# Proposal

## Why

El catálogo que Qualnexa obtiene al inspeccionar un proyecto Playwright no refleja sus tests reales: cuenta los bloques `test.describe` como tests, ignora las etiquetas declaradas con `{ tag }`, toma `@playwright` del `import` como etiqueta y aplica a todos los tests cualquier `@palabra` que aparezca en el archivo. Como consecuencia, los tests planificados de una selección por etiqueta salen inflados y el plan no coincide con lo que Playwright ejecuta (que sí es exacto, por `--grep`). Además los tests se identifican por su posición en el archivo (`ruta:1`, `ruta:2`…) y la ejecución de un test concreto se hace por `--grep` con su nombre, que también puede coincidir con otros tests del mismo nombre.

## What Changes

- El catálogo de Playwright solo registra como tests las llamadas `test(...)`, `test.only/skip/fixme/fail(...)` con título; `test.describe`, `test.step` y los hooks dejan de contarse. Los tests comentados no se cuentan.
- Cada test se identifica por `ruta:línea` (línea de su llamada `test(`) y registra esa línea.
- Etiquetas de un test: las `@tag` de su título, las de la opción `{ tag: ... }` (texto o lista) y las heredadas de los `test.describe` que lo contienen (título y `{ tag }`). Se registran con `@` (`@smoke`), igual que en Cucumber, Karate y Pytest. **BREAKING** (menor): las etiquetas de Playwright pasan de `smoke` a `@smoke`; los proyectos ya registrados se actualizan al re-inspeccionarlos.
- El spec (contenedor) ya no tiene etiquetas propias derivadas de buscar `@` en todo el archivo; las etiquetas del catálogo son la unión de las de sus tests.
- La selección `TESTS` de Playwright ejecuta `playwright test ruta:línea` por cada test elegido, en lugar de `--grep` por nombre.

## Capabilities

### New Capabilities

(ninguna)

### Modified Capabilities

- `project-registry`: nuevos requisitos "Tests del catálogo de Playwright" (qué es un test, su identificador y línea) y "Etiquetas de Playwright" (de dónde salen sus etiquetas).
- `framework-execution`: "Selección exacta de tests" añade el escenario de un test de Playwright ejecutado por su ubicación.

## Impact

- Backend: `adapters/frameworks/playwright-framework-adapter.ts` (descubrimiento) y un parser nuevo `adapters/frameworks/playwright-test-parser.ts` con tests unitarios; `adapters/execution/node/node-execution-recipe-provider.ts` (selección `TESTS` por `ruta:línea`) y su test.
- Sin cambios de API ni de persistencia: el catálogo se recalcula al inspeccionar. Ejecuciones antiguas conservan la selección con la que se lanzaron.
- Demo `examples/playwright-demo` y su E2E: los tests planificados por etiqueta pasan a coincidir con los ejecutados.
