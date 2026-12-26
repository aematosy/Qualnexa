## MODIFIED Requirements

### Requirement: Métricas del periodo

El sistema SHALL exponer, para un periodo de 7, 14 o 30 días que termina hoy en la zona horaria del cliente, el número de ejecuciones y sus tasas de éxito (`PASSED`), fallo (`FAILED`) y error técnico (`ERROR` o `TIMEOUT`) sobre las ejecuciones terminadas no canceladas, los tests ejecutados, la tasa de tests pasados y la duración media, junto con los mismos valores del periodo anterior de igual longitud. Las métricas MUST calcularse solo con ejecuciones almacenadas.

#### Scenario: Periodo con ejecuciones

- **WHEN** en los últimos 7 días hay 3 ejecuciones `PASSED`, 1 `FAILED` y 1 `ERROR`
- **THEN** el periodo tiene 5 ejecuciones, pass rate 60 %, failure rate 20 % y error rate 20 %

#### Scenario: Ejecuciones sin resultados

- **WHEN** en el periodo hay 1 ejecución `PASSED`, 1 `FAILED` y 1 `NO_RESULTS`
- **THEN** el periodo tiene 3 ejecuciones y el pass rate es 50 %, porque las `NO_RESULTS` no cuentan en las tasas

#### Scenario: Sin ejecuciones

- **WHEN** no hay ejecuciones en el periodo
- **THEN** las tasas y la duración media se devuelven vacías, no como 0 %

### Requirement: Tendencia diaria

El sistema SHALL devolver, por cada día del periodo en la zona horaria del cliente, el número de ejecuciones por estado (pasadas, fallidas, con error técnico, sin resultados, canceladas) y los tests pasados y fallidos, incluyendo los días sin ejecuciones.

#### Scenario: Días sin actividad

- **WHEN** se piden 14 días y solo hubo ejecuciones en 2 de ellos
- **THEN** la serie tiene 14 días y 12 de ellos con todos los valores a 0
