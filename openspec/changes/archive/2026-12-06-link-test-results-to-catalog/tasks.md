# Tasks

## 1. Resultado por test

- [x] 1.1 Activar la decodificación de entidades en `results/junit-xml-results-parser.ts` y añadir `catalogTestId?` a `ExecutionTestResult` (backend). Verificar con un test del parser: mensaje con `&#10;` y `&lt;` decodificados, testcase `<skipped/>` en `SKIPPED` y fuera de `failures`.

## 2. Enlace con el catálogo

- [x] 2.1 Añadir el contrato `TestResultLinker` en `core/execution/contracts.ts` y en `ExecutionService` enlazar los resultados con `plan.selectedTests` (primer linker de los frameworks del proyecto que encuentre un candidato único; etiquetas unidas). Verificar con un test unitario de la función de enlace (enlace único, ambiguo, sin linker).
- [x] 2.2 Implementar los linkers de Pytest y Playwright en `results/catalog-links/` con tests (parametrizado, clase, describe, ruta relativa a `testDir`, títulos repetidos sin enlace).
- [x] 2.3 Implementar los linkers de Karate (`[n:línea]`) y Cucumber/Serenity (feature + scenario, nombre único) con tests usando los formatos de la tabla del design.
- [x] 2.4 Registrar los linkers en `server.ts` (respetando CRLF) y añadir `catalogTestId?` a `frontend/src/types/execution-job.ts` y al tipo local de `App.tsx`. Verificar con `npm run typecheck` y `npm run build` del frontend.

## 3. Validación

- [x] 3.1 Typecheck y tests del backend, build y tests del frontend, `npx openspec validate --all --strict`.
- [x] 3.2 E2E real con `examples/pytest-demo` y `examples/playwright-demo`: todos los resultados enlazados (incluidos los parametrizados), etiquetas del catálogo presentes y mensajes sin `&#10;`.
- [x] 3.3 E2E real con `Karate_v2_demo` (un scenario) y `serenity-screenplay` (`loginOpenCart.feature`, entorno `ci`): resultados enlazados con su `feature:línea`, o sin enlazar si el formato no lo permite, documentándolo.
- [x] 3.4 Actualizar `CONTEXTO.md`: quitar "Resultado normalizado solo con conteos", anotar el enlace y sus límites.

## Workflow follow-up

- Archivar el change y sincronizar `execution-lifecycle`; entrada de bitácora 0.9.0 y commit.
