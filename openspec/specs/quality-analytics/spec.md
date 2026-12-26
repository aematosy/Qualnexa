# quality-analytics Specification

## Purpose

Métricas de calidad agregadas a partir del histórico real de ejecuciones almacenadas, para el Dashboard y futuras vistas de análisis.

## Requirements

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

### Requirement: Salud por proyecto

El sistema SHALL devolver para cada proyecto registrado sus ejecuciones del periodo, su pass rate, sus últimas ejecuciones (estado, fecha) y su duración media, incluyendo los proyectos sin ejecuciones. Un proyecto sin código en Qualnexa SHALL mostrar como número de tests los de su última ejecución.

#### Scenario: Proyecto nuevo

- **WHEN** un proyecto está registrado pero nunca se ejecutó
- **THEN** aparece con 0 ejecuciones y sin pass rate

#### Scenario: Proyecto que publica desde CI

- **WHEN** la última publicación de un proyecto sin código trae 14 tests
- **THEN** el dashboard muestra 14 tests para ese proyecto

### Requirement: Tests con más fallos e inestables

El sistema SHALL listar los tests que más veces fallaron en el periodo y los inestables (con resultados pasados y fallidos en el periodo, o marcados `FLAKY`), identificando cada test por su test del catálogo cuando el resultado está enlazado y, si no, por proyecto, suite y nombre.

#### Scenario: Mismo test en varias ejecuciones

- **WHEN** el test `tests/cart.spec.ts:15` falla en 3 ejecuciones del periodo
- **THEN** aparece una vez con 3 fallos, su último mensaje y la fecha del último fallo

#### Scenario: Test inestable

- **WHEN** un test pasa en una ejecución y falla en otra dentro del periodo
- **THEN** aparece entre los inestables con el número de pasadas y fallos

### Requirement: Actividad en curso y reciente

El sistema SHALL incluir las ejecuciones `RUNNING` y `QUEUED` y las ejecuciones más recientes con su estado, selección, duración y resultado.

#### Scenario: Ejecución en marcha

- **WHEN** hay una ejecución `RUNNING`
- **THEN** el dashboard la incluye entre las activas con su proyecto y su inicio

### Requirement: Análisis de reports

El sistema SHALL ofrecer, para un periodo y opcionalmente un proyecto y unos estados, el resumen de tests (ejecutados, pasados, fallidos, omitidos, pass rate), los tests por día y resultado, el pass rate por framework, los fallos agrupados por causa (categoría y patrón del mensaje), los tests más lentos y las ejecuciones con sus artifacts, calculado con ejecuciones almacenadas.

#### Scenario: Mismo fallo con datos distintos

- **WHEN** un test falla en dos ejecuciones con `expected 200 but was 503` y `expected 200 but was 500`
- **THEN** ambos fallos forman un único grupo con 2 ocurrencias

#### Scenario: Filtro por estado

- **WHEN** se piden los reports con estados `FAILED` y `ERROR`
- **THEN** solo se incluyen ejecuciones con esos estados

### Requirement: Respuesta con muchos usuarios

El dashboard y los reportes SHALL calcularse una sola vez para quienes piden lo mismo, mientras no cambie ninguna ejecución y como máximo durante 15 segundos. Los listados de ejecuciones MUST NOT leer los tests de cada una.

#### Scenario: Varias personas abren el dashboard

- **WHEN** varias personas piden el mismo dashboard a la vez
- **THEN** se calcula una vez y todas reciben el mismo resultado

#### Scenario: Termina una ejecución

- **WHEN** termina una ejecución y alguien vuelve a pedir el dashboard
- **THEN** el resultado la incluye
