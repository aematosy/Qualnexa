## MODIFIED Requirements

### Requirement: Ejecución asíncrona a partir de un plan

El sistema SHALL ejecutar un proyecto en dos pasos: primero crea un plan de ejecución (`POST /api/executions/plan`) con la selección de tests, el environment y los checks de readiness; después crea la ejecución a partir de un plan `READY` (`POST /api/executions/jobs`). La creación de la ejecución MUST responder de inmediato con la Execution en estado `QUEUED` y su `id`, y el proceso MUST correr en background sin bloquear la petición HTTP. Cada plan MUST ejecutarse una sola vez.

#### Scenario: Plan listo lanza la ejecución en background

- **WHEN** el cliente envía `POST /api/executions/jobs` con el `planId` de un plan `READY`
- **THEN** el sistema responde `202` con la Execution en `QUEUED` y la ejecuta en background

#### Scenario: Plan bloqueado no se ejecuta

- **WHEN** el plan tiene algún check de readiness `BLOCKED`
- **THEN** el plan queda en estado `BLOCKED` y `POST /api/executions/jobs` responde `400` sin crear la Execution

#### Scenario: El mismo plan enviado dos veces

- **WHEN** el cliente repite `POST /api/executions/jobs` con un `planId` ya ejecutado
- **THEN** el sistema responde `200` con la Execution existente, sin crear otra

### Requirement: Estados de ejecución

Una Execution SHALL tener uno de estos estados: `QUEUED`, `RUNNING`, `PASSED`, `FAILED`, `NO_RESULTS`, `ERROR`, `CANCELLED`, `TIMEOUT`. `FAILED` MUST usarse solo cuando los resultados de tests parseados muestran fallos; cualquier otra terminación anómala por causa técnica, de configuración o de runtime MUST ser `ERROR`.

#### Scenario: Tests fallidos

- **WHEN** los resultados parseados de la ejecución contienen al menos un test fallido
- **THEN** la Execution termina en `FAILED`

#### Scenario: Todos los tests pasan y el proceso termina bien

- **WHEN** los resultados parseados contienen al menos un test no omitido, ninguno fallido, y el exit code es 0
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

### Requirement: Cancelación controlada

El sistema SHALL permitir cancelar una Execution activa (`POST /api/executions/jobs/:id/cancel`) terminando únicamente el árbol de procesos asociado a esa Execution: primero con SIGTERM y, si sigue vivo tras 5 segundos, con SIGKILL. Una Execution en espera MUST salir de la cola sin iniciar su proceso. En ambos casos MUST terminar en `CANCELLED`.

#### Scenario: Cancelar una ejecución en curso

- **WHEN** el usuario cancela una Execution en `RUNNING`
- **THEN** su proceso y sus hijos se detienen y la Execution termina en `CANCELLED`

#### Scenario: Cancelar una ejecución terminada

- **WHEN** se pide cancelar una Execution que no está en `QUEUED` ni `RUNNING`
- **THEN** el sistema responde `400` sin cambiar su estado

#### Scenario: Cancelar una ejecución en espera

- **WHEN** el usuario cancela una Execution en `QUEUED`
- **THEN** termina en `CANCELLED` y su proceso nunca se inicia

### Requirement: Artifacts de la ejecución

El sistema SHALL recolectar al terminar los artifacts conocidos del framework del proyecto (reportes HTML, capturas, videos, etc.), copiarlos a un directorio propio de la Execution y permitir descargarlos (`GET /api/executions/jobs/:id/artifacts/:index/download`). Solo MUST incluir archivos creados o reescritos por esa ejecución y los recursos que sus reportes necesitan.

#### Scenario: Descargar un artifact

- **WHEN** el usuario descarga un artifact listado en una Execution terminada
- **THEN** el sistema devuelve el archivo como adjunto, o `404` si ya no existe en disco

#### Scenario: Nombre del reporte comprimido

- **WHEN** una ejecución de `Karate_v2_demo` iniciada el 6/12/2026 a las 14:47 genera varios archivos HTML de reporte
- **THEN** se agrupan en `karate-v2-demo_061226_1447.zip`, que se descarga con ese nombre

#### Scenario: Capturas de una ejecución anterior

- **WHEN** la carpeta del proyecto conserva capturas y reportes de otra ejecución y la actual no genera ninguno
- **THEN** la Execution no tiene artifacts

### Requirement: Ejecuciones sin resultados

`PASSED` MUST exigir resultados parseados con al menos un test no omitido; el exit code 0 por sí solo MUST NOT bastar. Un proceso que termina bien sin resultados que prueben que se ejecutaron tests SHALL terminar en `NO_RESULTS`, con ciclo de vida `COMPLETED`.

#### Scenario: Comando que no ejecuta tests

- **WHEN** un Custom Command termina con exit code 0 sin generar ningún reporte
- **THEN** la Execution termina en `NO_RESULTS` con ciclo de vida `COMPLETED`, nunca en `PASSED`

#### Scenario: Todos los tests omitidos

- **WHEN** el reporte lista 2 tests, los 2 omitidos, y el exit code es 0
- **THEN** la Execution termina en `NO_RESULTS` indicando que se omitieron todos

## ADDED Requirements

### Requirement: Cola de ejecuciones

El sistema SHALL ejecutar a la vez como máximo `QUALNEXA_MAX_CONCURRENT_EXECUTIONS` ejecuciones (de 1 a 32, 2 por defecto) y nunca dos cuyas carpetas de trabajo coincidan o estén una dentro de otra. Las demás MUST esperar en `QUEUED`, con una entrada `system` que lo indique, e iniciarse por orden de creación cuando puedan.

#### Scenario: Límite alcanzado

- **WHEN** hay 2 ejecuciones en curso con el límite por defecto y se lanza una tercera
- **THEN** la tercera queda en `QUEUED` y empieza cuando termina una de las otras

#### Scenario: Dos ejecuciones del mismo proyecto

- **WHEN** se lanza un proyecto que ya está en ejecución
- **THEN** la segunda espera a que termine la primera, y las de otros proyectos no se retrasan por ella

### Requirement: Archivos de resultados dañados

Un XML de resultados de la ejecución que no se puede leer o está mal formado SHALL nombrarse en el log con su causa y MUST NOT contarse. La Execution MUST terminar en `FAILED` si los demás resultados muestran fallos y en `ERROR` en otro caso, indicando que los resultados están incompletos.

#### Scenario: Reporte cortado junto a otro correcto

- **WHEN** un reporte está completo y en verde y otro quedó a medio escribir
- **THEN** la Execution termina en `ERROR` y nombra el archivo dañado
