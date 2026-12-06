# Spec Delta

## MODIFIED Requirements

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

#### Scenario: Ejemplos de un Scenario Outline de Karate

- **WHEN** Karate reporta `[1.2:14] Filtrar reservas desde CSV - lastname=Brown`, una fila de Examples del outline declarado en la línea 7
- **THEN** su resultado se enlaza con `…/csv-data-driven.feature:7`
