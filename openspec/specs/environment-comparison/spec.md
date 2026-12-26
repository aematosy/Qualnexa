# environment-comparison Specification

## Purpose

Comparar la calidad entre entornos y entre ramas para encontrar qué falla solo en un sitio y qué ha empeorado de uno a otro, a partir de las ejecuciones guardadas (locales y de CI).

## Requirements

### Requirement: Vista general por entorno o rama

El sistema SHALL mostrar, para la dimensión elegida (entorno o rama), el proyecto (o todos) y el periodo (7, 14, 30 o 60 días), una fila por cada valor visto en las ejecuciones terminadas del periodo, con ejecuciones, pass rate, duración media, último estado, fecha de la última ejecución y pass rate diario, calculados con las reglas del Dashboard (las canceladas y las `NO_RESULTS` no cuentan).

#### Scenario: Entornos de un proyecto

- **WHEN** en Compare se elige la dimensión entorno, el proyecto `playwright-demo` y 14 días, con 3 ejecuciones en `qa` (todas pasan) y 2 en `staging` (una falla)
- **THEN** se ven dos filas: `qa` con 3 ejecuciones y 100 % de pass rate, y `staging` con 2 ejecuciones y 50 %

### Requirement: Ejecuciones sin entorno o sin rama

Las ejecuciones sin entorno o sin rama SHALL agruparse en el valor "sin entorno" o "sin rama", que se puede comparar como cualquier otro.

#### Scenario: Ejecuciones locales sin rama

- **WHEN** se elige la dimensión rama y hay ejecuciones lanzadas desde Qualnexa (sin rama) y publicadas desde `main`
- **THEN** aparecen las filas "sin rama" y `main`, y se pueden comparar entre sí

### Requirement: Comparación entre dos valores

El sistema SHALL comparar un valor base A con un valor B de la misma dimensión, para el proyecto y periodo elegidos, mostrando los indicadores de cada lado y su diferencia, y una lista de tests con un veredicto calculado a partir de las ejecuciones de cada lado.

#### Scenario: Indicadores lado a lado

- **WHEN** se compara `qa` (A) con `staging` (B)
- **THEN** se ven para cada lado ejecuciones, pass rate, duración media y tests distintos ejecutados, y la diferencia de pass rate y duración de B respecto a A

### Requirement: Veredicto por test

Cada test ejecutado en al menos un lado SHALL recibir el primer veredicto que cumpla, en este orden: **Regresión** (último resultado pasa en A y falla en B), **Mejora** (falla en A y pasa en B), **Falla en ambos**, **Inestable** (pasó y falló en un mismo lado en el periodo), **Más lento** (pasa en ambos y su mediana en B es ≥1,5 veces y ≥500 ms mayor que en A), **Solo en A**, **Solo en B** o **Sin cambios**.

#### Scenario: Regresión entre ramas

- **WHEN** el test "checkout pays" pasó en su última ejecución de `main` y falló en la última de `feature/pay`
- **THEN** al comparar `main` → `feature/pay` aparece como Regresión, con el mensaje de su último fallo en B

#### Scenario: Más lento

- **WHEN** un test pasa en ambos entornos con mediana de 800 ms en `qa` y 2.000 ms en `staging`
- **THEN** su veredicto es Más lento

#### Scenario: Test no ejecutado en un lado

- **WHEN** un test solo se ejecutó en `staging`
- **THEN** su veredicto al comparar `qa` → `staging` es Solo en B

#### Scenario: Valores iguales

- **WHEN** se intenta comparar un valor consigo mismo
- **THEN** la respuesta es 400 explicando que A y B deben ser distintos

### Requirement: Identidad y orden de los tests comparados

Un test SHALL identificarse por su test del catálogo cuando está enlazado y, si no, por suite y nombre. La lista SHALL ordenarse por gravedad del veredicto y mostrar los contadores por veredicto; los tests Sin cambios SHALL contarse pero solo listarse si se piden.

#### Scenario: Contadores

- **WHEN** una comparación tiene 2 regresiones y 40 tests sin cambios
- **THEN** se ven los contadores "2 regresiones" y "40 sin cambios", y la lista muestra primero las 2 regresiones sin listar los 40 tests sin cambios

### Requirement: Acceso al histórico desde la comparación

Cada test de la comparación SHALL poder abrir su histórico, y cada lado SHALL enlazar a su última ejecución.

#### Scenario: Abrir el histórico de una regresión

- **WHEN** en la comparación se pulsa sobre un test con veredicto Regresión
- **THEN** se abre su histórico con sus ejecuciones de ambos lados
