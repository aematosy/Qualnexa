# Tasks

## 1. Parser del catálogo de Playwright

- [x] 1.1 Crear `backend/src/adapters/frameworks/playwright-test-parser.ts` (`parsePlaywrightFile`) que ignore comentarios y literales, reconozca `test`/`test.only|skip|fixme|fail` con título y `test.describe` (y variantes) con su cuerpo, y devuelva tests con id `ruta:línea`, línea, título y etiquetas `@…` (título, opción `tag` texto/lista, heredadas de describes). Verificar con `playwright-test-parser.test.ts`: describe no cuenta como test, `{ tag }` detectado, `@playwright/test` no es etiqueta, herencia de describe anidado, test comentado ignorado, `test.step` y hooks ignorados.
- [x] 1.2 Usar el parser en `PlaywrightFrameworkAdapter.discoverTests`: contenedor con `labels: []` y etiquetas del catálogo = unión de las de sus tests. Verificar inspeccionando `examples/playwright-demo`: 5 tests, etiquetas `@regression` y `@smoke`.

## 2. Ejecución de un test por ubicación

- [x] 2.1 En `node-execution-recipe-provider.ts`, selección `TESTS`: pasar `ruta:línea` por test seleccionado con línea; sin línea, mantener ruta + `--grep` por nombre. Verificar con `node-execution-recipe-provider.test.ts` (ambos casos).

## 3. Validación

- [x] 3.1 Typecheck y tests del backend (`npm run typecheck`, `npm test`), build del frontend y `npx openspec validate --all --strict` en verde.
- [x] 3.2 E2E real con `examples/playwright-demo` sobre un backend temporal: `@smoke` planifica 2 y ejecuta 2 (PASSED), `@regression` planifica 2 y ejecuta 2 (FAILED, 1 fallo), un test elegido ejecuta solo ese test (PASSED 1), spec `checkout` ejecuta 2; y regresión del E2E de Pytest.
- [x] 3.3 Actualizar `CONTEXTO.md`: quitar la limitación del catálogo de Playwright, anotar la nueva (tests dinámicos / `test` renombrado) y la tabla de frameworks (etiquetas con `@`, test por `ruta:línea`).

## Workflow follow-up

- Archivar el change y sincronizar `project-registry` y `framework-execution`; entrada de bitácora y commit.
