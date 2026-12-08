# Spec Delta

## ADDED Requirements

### Requirement: Resultados por test

El resultado normalizado SHALL incluir cada test ejecutado con su suite, nombre, estado (`PASSED`, `FAILED`, `SKIPPED` o `FLAKY`) y duración, y para los que fallan su mensaje, stacktrace y categoría de fallo. Los textos MUST guardarse con las entidades XML decodificadas.

#### Scenario: Test fallido de Pytest

- **WHEN** una ejecución de Pytest tiene un test cuyo assert falla
- **THEN** su resultado tiene estado `FAILED`, categoría `ASSERTION` y un mensaje con saltos de línea reales en lugar de `&#10;`

#### Scenario: Test omitido

- **WHEN** un test se marca como omitido en el JUnit XML
- **THEN** su resultado tiene estado `SKIPPED` y no aparece entre los fallos

### Requirement: Enlace de resultados con el catálogo

Cada resultado por test SHALL enlazarse con el test del catálogo planificado en esa ejecución (`catalogTestId`) cuando la correspondencia sea única, y entonces MUST llevar las etiquetas de ese test. Si ningún test planificado corresponde, o corresponden varios, el resultado MUST quedar sin enlazar y conservar sus propias etiquetas.

#### Scenario: Pytest parametrizado

- **WHEN** se ejecuta `tests/test_cart.py::test_total_parametrized` con 2 parámetros
- **THEN** los 2 resultados se enlazan con `tests/test_cart.py::test_total_parametrized` y llevan sus etiquetas

#### Scenario: Playwright dentro de un describe

- **WHEN** se ejecuta el test `computes shipping @smoke` del describe `checkout` en `tests/checkout.spec.ts`
- **THEN** su resultado se enlaza con `tests/checkout.spec.ts:<línea>` y lleva la etiqueta `@smoke`

#### Scenario: Karate por línea

- **WHEN** Karate reporta el scenario `[1:9] Crear una reserva aislada` de `features/api/create-booking`
- **THEN** su resultado se enlaza con el test del catálogo `…/features/api/create-booking.feature:9`

#### Scenario: Correspondencia ambigua

- **WHEN** dos tests planificados del mismo archivo tienen el mismo título y el reporte no indica la línea
- **THEN** sus resultados quedan sin enlazar

#### Scenario: Ejecución anterior al enlace

- **WHEN** se consulta una ejecución guardada antes de este cambio
- **THEN** sus resultados se devuelven igual que antes, sin `catalogTestId`
