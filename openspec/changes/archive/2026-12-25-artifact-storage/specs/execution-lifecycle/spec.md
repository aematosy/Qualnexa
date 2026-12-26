## MODIFIED Requirements

### Requirement: Artifacts de la ejecución

El sistema SHALL recolectar al terminar los artifacts conocidos del framework del proyecto (reportes HTML, capturas, videos, etc.), guardarlos como propios de la Execution y permitir descargarlos (`GET /api/executions/jobs/:id/artifacts/:index/download`). Solo MUST incluir archivos creados o reescritos por esa ejecución y los recursos que sus reportes necesitan.

#### Scenario: Descargar un artifact

- **WHEN** el usuario descarga un artifact listado en una Execution terminada
- **THEN** el sistema devuelve el archivo como adjunto, o `404` si ya no existe

#### Scenario: Nombre del reporte comprimido

- **WHEN** una ejecución de `Karate_v2_demo` iniciada el 6/12/2026 a las 14:47 genera varios archivos HTML de reporte
- **THEN** se agrupan en `karate-v2-demo_061226_1447.zip`, que se descarga con ese nombre

#### Scenario: Capturas de una ejecución anterior

- **WHEN** la carpeta del proyecto conserva capturas y reportes de otra ejecución y la actual no genera ninguno
- **THEN** la Execution no tiene artifacts

### Requirement: Persistencia de ejecuciones

Cada Execution SHALL guardarse en almacenamiento persistente al crearse y en cada cambio de estado, incluido el estado final con su exit code, resultado normalizado, artifacts y error. Sus entradas de log MUST guardarse a intervalos de pocos segundos mientras está `RUNNING` y completas al terminar. Una Execution terminada MUST poder consultarse después de reiniciar el backend con la misma información; su log y sus artifacts, hasta que venza su conservación.

#### Scenario: Ejecución terminada tras un reinicio

- **WHEN** una Execution terminó y después el backend se reinicia
- **THEN** `GET /api/executions/jobs/:id` devuelve su estado final, resultado y artifacts, y `GET /api/executions/jobs/:id/logs` devuelve todas sus entradas

#### Scenario: Artifacts tras un reinicio

- **WHEN** una Execution terminada tiene artifacts y el backend se reinicia
- **THEN** sus artifacts siguen listados y descargables
