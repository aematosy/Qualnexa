## MODIFIED Requirements

### Requirement: Eventos de una ejecución terminada

Al terminar una ejecución (lanzada desde Qualnexa o publicada desde CI) el sistema SHALL evaluar los eventos sin retrasarla: **ejecución fallida** (`FAILED`, `ERROR`, `TIMEOUT`); **regresión** (tests que pasaron en la ejecución anterior del mismo proyecto, entorno y rama y ahora fallan); **recuperado** (pasa tras una ejecución anterior fallida del mismo ámbito). Las ejecuciones canceladas MUST NOT notificar.

#### Scenario: Regresión desde CI

- **WHEN** la ejecución anterior de `checkout-web` en `staging`/`main` pasó "pays" y la nueva publicada desde CI lo falla
- **THEN** las reglas de regresión que coinciden envían un aviso que nombra "pays" y su mensaje de fallo

#### Scenario: Ejecución sin resultados

- **WHEN** una ejecución termina en `NO_RESULTS`
- **THEN** se notifica como ejecución fallida si el framework generó un reporte con 0 tests o con todos omitidos, y no se notifica si no hubo ningún reporte

#### Scenario: Un error en la notificación no afecta a la ejecución

- **WHEN** el webhook de Slack responde con error
- **THEN** la ejecución termina igual con su estado y el envío queda como fallido en el histórico
