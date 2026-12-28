## ADDED Requirements

### Requirement: Comparar dos ejecuciones

El MCP SHALL comparar una ejecución con otra del mismo proyecto o, si no se indica, con la última anterior que pasó. SHALL decir qué tests fallan ahora y antes pasaban, cuáles siguen fallando, se arreglaron, tardan más, son nuevos o no se ejecutaron. Una ejecución sin resultados MUST NOT compararse.

#### Scenario: Fallo nuevo

- **WHEN** un test pasó en la base y falla en la ejecución
- **THEN** aparece como fallo nuevo, con lo que pasó

#### Scenario: Ejecución de otro espacio como base

- **WHEN** la ejecución base es de otro espacio
- **THEN** recibe que no existe, y queda como denegado

### Requirement: Tests inestables por MCP

El MCP SHALL llamar inestable solo a un test que pasó al reintentar, que pasó y falló con el mismo commit y entorno, o que cambió de resultado dos veces o más en el mismo entorno y rama. SHALL decir cuántos tests tienen pocas ejecuciones para saberlo.

#### Scenario: Test que se rompió

- **WHEN** un test pasaba y desde un día siempre falla
- **THEN** no aparece como inestable

#### Scenario: Poco histórico

- **WHEN** un test solo se ejecutó dos veces
- **THEN** se cuenta entre los que tienen pocas ejecuciones

### Requirement: Tests lentos por MCP

El MCP SHALL dar los tests que más tardan, por la mediana de las veces que pasaron en cada entorno, y los que ahora tardan más que en el periodo anterior, con al menos tres ejecuciones en cada uno. Un test sin duración MUST NOT contarse como cero.

#### Scenario: Ahora tarda más

- **WHEN** la mediana de un test pasa de 800 ms a 2.000 ms entre periodos, con tres ejecuciones en cada uno
- **THEN** aparece entre los que tardan más que antes, con las dos medianas
