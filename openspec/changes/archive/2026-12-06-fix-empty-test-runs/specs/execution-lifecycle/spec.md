# Spec Delta

## MODIFIED Requirements

### Requirement: Estados de ejecución

Una Execution SHALL tener uno de estos estados: `QUEUED`, `RUNNING`, `PASSED`, `FAILED`, `ERROR`, `CANCELLED`, `TIMEOUT`. `FAILED` MUST usarse solo cuando los resultados de tests parseados muestran fallos; cualquier otra terminación anómala por causa técnica, de configuración o de runtime MUST ser `ERROR`.

#### Scenario: Tests fallidos

- **WHEN** los resultados parseados de la ejecución contienen al menos un test fallido
- **THEN** la Execution termina en `FAILED`

#### Scenario: Todos los tests pasan y el proceso termina bien

- **WHEN** los resultados parseados no contienen fallos y el exit code es 0
- **THEN** la Execution termina en `PASSED`

#### Scenario: Tests verdes pero el proceso falla

- **WHEN** los resultados parseados no contienen fallos pero el exit code es distinto de 0
- **THEN** la Execution termina en `ERROR` con un mensaje que indica revisar errores de build o del runner

#### Scenario: Exit code distinto de 0 sin resultados

- **WHEN** el proceso termina con exit code distinto de 0 y no se encontraron resultados de tests
- **THEN** la Execution termina en `ERROR` indicando que no se puede saber si los tests se ejecutaron

#### Scenario: Proceso sin resultados y exit code 0

- **WHEN** el proceso termina con exit code 0 y no se encontraron resultados de tests
- **THEN** la Execution termina en `PASSED`

#### Scenario: El proceso no puede arrancar

- **WHEN** el ejecutable no existe, el directorio de trabajo no existe o no hay permisos
- **THEN** la Execution termina en `ERROR` con un mensaje que explica la causa, conservando los logs capturados hasta ese momento

#### Scenario: Reporte sin tests

- **WHEN** el framework genera su reporte pero este lista 0 tests (por ejemplo, el scenario elegido está excluido por `@ignore`), aunque el exit code sea 0
- **THEN** la Execution termina en `ERROR` con un mensaje que indica cuántos tests se planificaron y que el framework no ejecutó ninguno
