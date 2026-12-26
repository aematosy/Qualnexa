## MODIFIED Requirements

### Requirement: Ejecuciones en el detalle de proyecto

El panel de ejecuciones del detalle de un proyecto SHALL mostrar en cada fila qué se seleccionó, y su filtro de estado MUST ofrecer y aplicar los estados canónicos de ejecución (`QUEUED`, `RUNNING`, `PASSED`, `FAILED`, `NO_RESULTS`, `ERROR`, `CANCELLED`, `TIMEOUT`).

#### Scenario: Filtrar ejecuciones fallidas del proyecto

- **WHEN** el usuario filtra el panel de ejecuciones del proyecto por `FAILED`
- **THEN** ve exactamente las ejecuciones de ese proyecto en estado `FAILED`

#### Scenario: Qué se ejecutó

- **WHEN** una ejecución del proyecto se lanzó por el tag `@smoke`
- **THEN** su fila indica `@smoke` como selección
