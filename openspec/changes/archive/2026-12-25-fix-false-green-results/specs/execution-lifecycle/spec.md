## ADDED Requirements

### Requirement: Ejecuciones sin resultados

`PASSED` MUST exigir resultados parseados con al menos un test; el exit code 0 por sí solo MUST NOT bastar. Un proceso que termina bien sin resultados que prueben que se ejecutaron tests SHALL terminar en `NO_RESULTS`, con ciclo de vida `COMPLETED`.

#### Scenario: Comando que no ejecuta tests

- **WHEN** un Custom Command termina con exit code 0 sin generar ningún reporte
- **THEN** la Execution termina en `NO_RESULTS` con ciclo de vida `COMPLETED`, nunca en `PASSED`

### Requirement: Lectura de fallos en JUnit XML

El sistema SHALL considerar fallido todo `<testcase>` que contenga un `<failure>` o `<error>`, tenga o no atributos o contenido y aunque aparezca repetido, y SHALL leer los tests de las suites anidadas a cualquier profundidad. Los totales de una `<testsuite>` MUST usarse solo cuando no contiene tests ni suites.

#### Scenario: Fallo solo con texto

- **WHEN** un reporte contiene `<failure>expected 1</failure>` sin atributos
- **THEN** el test cuenta como fallido con ese texto como mensaje

#### Scenario: Fallo vacío o repetido

- **WHEN** un test contiene `<failure/>` o varios `<failure>`
- **THEN** cuenta como un único test fallido

#### Scenario: Suites anidadas

- **WHEN** una suite contiene otra suite con un test fallido
- **THEN** el fallo se cuenta una sola vez y la Execution no termina en `PASSED`

## MODIFIED Requirements

### Requirement: Estados de ejecución

Una Execution SHALL tener uno de estos estados: `QUEUED`, `RUNNING`, `PASSED`, `FAILED`, `NO_RESULTS`, `ERROR`, `CANCELLED`, `TIMEOUT`. `FAILED` MUST usarse solo cuando los resultados de tests parseados muestran fallos; cualquier otra terminación anómala por causa técnica, de configuración o de runtime MUST ser `ERROR`.

#### Scenario: Tests fallidos

- **WHEN** los resultados parseados de la ejecución contienen al menos un test fallido
- **THEN** la Execution termina en `FAILED`

#### Scenario: Todos los tests pasan y el proceso termina bien

- **WHEN** los resultados parseados contienen al menos un test, ninguno fallido, y el exit code es 0
- **THEN** la Execution termina en `PASSED`

#### Scenario: Tests verdes pero el proceso falla

- **WHEN** los resultados parseados no contienen fallos pero el exit code es distinto de 0
- **THEN** la Execution termina en `ERROR` con un mensaje que indica revisar errores de build o del runner

#### Scenario: Exit code distinto de 0 sin resultados

- **WHEN** el proceso termina con exit code distinto de 0 y no se encontraron resultados de tests
- **THEN** la Execution termina en `ERROR` indicando que no se puede saber si los tests se ejecutaron

#### Scenario: Proceso sin resultados y exit code 0

- **WHEN** el proceso termina con exit code 0 y no se encontraron resultados de tests
- **THEN** la Execution termina en `NO_RESULTS` indicando que no se puede saber si los tests se ejecutaron

#### Scenario: El proceso no puede arrancar

- **WHEN** el ejecutable no existe, el directorio de trabajo no existe o no hay permisos
- **THEN** la Execution termina en `ERROR` con un mensaje que explica la causa, conservando los logs capturados hasta ese momento

#### Scenario: Reporte sin tests

- **WHEN** el framework genera su reporte pero este lista 0 tests (por ejemplo, el scenario elegido está excluido por `@ignore`), y el exit code es 0
- **THEN** la Execution termina en `NO_RESULTS` con un mensaje que indica cuántos tests se planificaron y que el framework no ejecutó ninguno
