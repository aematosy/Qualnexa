# Spec Delta

## ADDED Requirements

### Requirement: Filas de Examples elegidas

Una selección de tests SHALL poder indicar, por test, las líneas de las filas de Examples que se van a ejecutar; cada fila MUST ejecutarse una sola vez y su resultado MUST enlazarse con el scenario.

#### Scenario: Una fila de un outline de Karate

- **WHEN** se ejecuta `data-driven.feature:7` eligiendo solo la fila de la línea 17
- **THEN** se ejecuta un único test y su resultado se enlaza con `data-driven.feature:7`

#### Scenario: Dos filas del mismo feature

- **WHEN** se eligen las filas de las líneas 16 y 17
- **THEN** cada fila se ejecuta exactamente una vez

### Requirement: Reporte de Serenity por ejecución

Las ejecuciones de Serenity SHALL generar su reporte propio en el directorio de reportes de la ejecución, de modo que solo contenga los resultados de esa ejecución.

#### Scenario: Resultados anteriores en el proyecto

- **WHEN** el proyecto tiene resultados de Serenity de ejecuciones anteriores y se ejecuta un solo scenario
- **THEN** el reporte de la ejecución contiene solo ese scenario
