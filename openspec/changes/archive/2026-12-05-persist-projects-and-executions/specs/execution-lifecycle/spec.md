# Spec Delta

## ADDED Requirements

### Requirement: Persistencia de ejecuciones

Cada Execution SHALL guardarse en almacenamiento persistente al crearse y en cada cambio de estado, incluido el estado final con su exit code, resultado normalizado, artifacts, error y logs completos. Mientras está `RUNNING`, sus logs MUST guardarse periódicamente, a intervalos de pocos segundos. Una Execution terminada MUST poder consultarse (`GET /api/executions/jobs/:id`) después de reiniciar el backend, con la misma información que antes del reinicio.

#### Scenario: Ejecución terminada tras un reinicio

- **WHEN** una Execution terminó y después el backend se reinicia
- **THEN** `GET /api/executions/jobs/:id` devuelve su estado final, resultado, artifacts y logs completos

#### Scenario: Artifacts tras un reinicio

- **WHEN** una Execution terminada tiene artifacts y el backend se reinicia
- **THEN** sus artifacts siguen listados y descargables

### Requirement: Ejecuciones interrumpidas por un reinicio

Al arrancar, el sistema SHALL marcar como `ERROR` toda Execution guardada en `QUEUED` o `RUNNING`, fijando `finishedAt` y un mensaje que indique que el backend se detuvo durante la ejecución. Los logs guardados hasta ese momento MUST conservarse.

#### Scenario: Backend reiniciado con una ejecución en curso

- **WHEN** el backend se detiene mientras una Execution está `RUNNING` y luego vuelve a arrancar
- **THEN** esa Execution pasa a `ERROR` con un mensaje de ejecución interrumpida y conserva los logs guardados hasta entonces

#### Scenario: Ejecuciones terminadas no se modifican al arrancar

- **WHEN** el backend arranca y hay ejecuciones en estados finales
- **THEN** su estado y sus datos no cambian
