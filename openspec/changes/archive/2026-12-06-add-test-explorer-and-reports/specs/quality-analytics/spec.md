# Spec Delta

## ADDED Requirements

### Requirement: Análisis de reports

El sistema SHALL ofrecer, para un periodo y opcionalmente un proyecto y unos estados, el resumen de tests (ejecutados, pasados, fallidos, omitidos, pass rate), los tests por día y resultado, el pass rate por framework, los fallos agrupados por causa (categoría y patrón del mensaje), los tests más lentos y las ejecuciones con sus artifacts, calculado con ejecuciones almacenadas.

#### Scenario: Mismo fallo con datos distintos

- **WHEN** un test falla en dos ejecuciones con `expected 200 but was 503` y `expected 200 but was 500`
- **THEN** ambos fallos forman un único grupo con 2 ocurrencias

#### Scenario: Filtro por estado

- **WHEN** se piden los reports con estados `FAILED` y `ERROR`
- **THEN** solo se incluyen ejecuciones con esos estados
