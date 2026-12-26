## MODIFIED Requirements

### Requirement: Ejecuciones interrumpidas por un reinicio

Al arrancar, el sistema SHALL marcar como `ERROR` toda Execution guardada en `QUEUED` o `RUNNING`, fijando `finishedAt` y un mensaje que indique que el backend se detuvo durante la ejecución. Los logs guardados hasta ese momento MUST conservarse. Las de un equipo conectado o de GitHub MUST seguir en su estado: no ocurren en el backend.

#### Scenario: Backend reiniciado con una ejecución en curso

- **WHEN** el backend se detiene mientras una Execution está `RUNNING` y luego vuelve a arrancar
- **THEN** esa Execution pasa a `ERROR` con un mensaje de ejecución interrumpida y conserva los logs guardados hasta entonces

#### Scenario: Ejecuciones terminadas no se modifican al arrancar

- **WHEN** el backend arranca y hay ejecuciones en estados finales
- **THEN** su estado y sus datos no cambian

#### Scenario: Ejecución en un equipo conectado

- **WHEN** el backend se reinicia mientras un equipo conectado ejecuta
- **THEN** la ejecución continúa y recibe su resultado
