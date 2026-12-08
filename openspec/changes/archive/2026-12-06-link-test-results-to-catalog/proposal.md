# Proposal

## Why

Qualnexa ya guarda por cada ejecución el resultado de cada test (suite, nombre, estado, duración, fallo con mensaje, stacktrace y categoría) a partir del JUnit XML, y la sección Reports lo muestra, pero nada de eso está en las specs y tiene tres defectos visibles en ejecuciones reales: los mensajes llegan con entidades XML sin decodificar (`assert -1 >= 0&#10; + where…`), el resultado no sabe a qué test del catálogo corresponde (`pytest:tests.test_cart:test_total` frente a `tests/test_cart.py::test_total`) y sus etiquetas están vacías salvo en Karate. Sin ese enlace no se puede relacionar el histórico de un test con el catálogo, reejecutar solo los fallidos ni filtrar resultados por etiqueta.

## What Changes

- Los resultados por test pasan a estar especificados: suite, nombre, estado (`PASSED`, `FAILED`, `SKIPPED`, `FLAKY`), duración y, si falla, mensaje, stacktrace y categoría.
- Los textos del JUnit XML (mensajes, stacktraces, nombres) se guardan con sus entidades decodificadas (`&#10;` → salto de línea, `&lt;` → `<`).
- Cada resultado se enlaza, cuando puede identificarse sin ambigüedad, con el test del catálogo que se planificó (`catalogTestId`) y toma sus etiquetas. Si no hay correspondencia única, queda sin enlazar; nunca se adivina.
- La correspondencia la resuelve cada framework (Pytest, Playwright, Karate, Cucumber/Serenity) en un componente propio; el núcleo solo los invoca.
- El frontend recibe `catalogTestId` en el tipo del resultado; las etiquetas ya se muestran en Reports.
- `CONTEXTO.md` deja de decir que el resultado solo tiene conteos.

## Capabilities

### New Capabilities

(ninguna)

### Modified Capabilities

- `execution-lifecycle`: nuevos requisitos "Resultados por test" y "Enlace de resultados con el catálogo".

## Impact

- Backend: `results/junit-xml-results-parser.ts` (decodificación de entidades), modelo `ExecutionTestResult.catalogTestId`, contrato nuevo de enlace en `core/execution/contracts.ts`, `ExecutionService` (enlaza tras parsear con los tests del plan), implementaciones por framework en `results/catalog-links/` y registro en `server.ts`.
- Frontend: `types/execution-job.ts` y el tipo local de `App.tsx` (campo opcional).
- Persistencia: sin migración; el campo se guarda dentro del JSON de la ejecución. Las ejecuciones antiguas quedan sin enlace.
