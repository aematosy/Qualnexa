# execution-lifecycle Specification

## Purpose

Define cómo Qualnexa crea, ejecuta, observa, cancela y cierra una ejecución (Execution) de cualquier proyecto registrado, independientemente de su framework, y cómo decide su estado final.

## Requirements

### Requirement: Ejecución asíncrona a partir de un plan

El sistema SHALL ejecutar un proyecto en dos pasos: primero crea un plan de ejecución (`POST /api/executions/plan`) con la selección de tests, el environment y los checks de readiness; después crea la ejecución a partir de un plan `READY` (`POST /api/executions/jobs`). La creación de la ejecución MUST responder de inmediato con la Execution en estado `QUEUED` y su `id`, y el proceso MUST correr en background sin bloquear la petición HTTP.

#### Scenario: Plan listo lanza la ejecución en background

- **WHEN** el cliente envía `POST /api/executions/jobs` con el `planId` de un plan `READY`
- **THEN** el sistema responde `202` con la Execution en `QUEUED` y la ejecuta en background

#### Scenario: Plan bloqueado no se ejecuta

- **WHEN** el plan tiene algún check de readiness `BLOCKED`
- **THEN** el plan queda en estado `BLOCKED` y `POST /api/executions/jobs` responde `400` sin crear la Execution

### Requirement: Resolución genérica del comando

El sistema SHALL resolver el proceso a ejecutar (ejecutable, argumentos, directorio de trabajo, variables de entorno y timeout) sin lógica específica de framework en el núcleo. Si el proyecto tiene un Custom Command configurado, MUST usarlo. Si no, MUST usar el adapter de build tool que soporte el proyecto (hoy Maven y Gradle). Si ninguno aplica, la Execution MUST terminar en `ERROR` indicando que se configure un Custom Command.

#### Scenario: Custom Command tiene prioridad

- **WHEN** el proyecto tiene un Custom Command configurado
- **THEN** la Execution ejecuta ese comando en el directorio de trabajo configurado o, si no hay, en la raíz del proyecto

#### Scenario: Proyecto sin receta de ejecución

- **WHEN** el proyecto no tiene Custom Command ni un adapter de build tool que lo soporte
- **THEN** la Execution termina en `ERROR` con un mensaje que indica configurar un Custom Command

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

### Requirement: Origen de la ejecución

Toda Execution SHALL registrar su origen (`trigger`): `MANUAL`, `SCHEDULED`, `API`, `CI` o `RETRY`. Las ejecuciones iniciadas desde la UI MUST registrarse como `MANUAL`.

#### Scenario: Ejecución lanzada desde la UI

- **WHEN** el usuario ejecuta un proyecto desde la interfaz
- **THEN** la Execution tiene `trigger` igual a `MANUAL`

### Requirement: Logs de la ejecución

El sistema SHALL capturar stdout y stderr del proceso mientras corre y exponerlos en `GET /api/executions/jobs/:id` para que el frontend los muestre en vivo (polling). Los logs MUST seguir disponibles cuando la Execution termina.

#### Scenario: Logs visibles durante la ejecución

- **WHEN** una Execution está en `RUNNING` y el proceso escribe en stdout o stderr
- **THEN** la siguiente consulta de la Execution incluye esa salida

### Requirement: Cancelación controlada

El sistema SHALL permitir cancelar una Execution activa (`POST /api/executions/jobs/:id/cancel`) terminando únicamente el árbol de procesos asociado a esa Execution: primero con SIGTERM y, si sigue vivo tras 5 segundos, con SIGKILL. La Execution MUST terminar en `CANCELLED`.

#### Scenario: Cancelar una ejecución en curso

- **WHEN** el usuario cancela una Execution en `RUNNING`
- **THEN** su proceso y sus hijos se detienen y la Execution termina en `CANCELLED`

#### Scenario: Cancelar una ejecución terminada

- **WHEN** se pide cancelar una Execution que no está en `QUEUED` ni `RUNNING`
- **THEN** el sistema responde `400` sin cambiar su estado

### Requirement: Timeout

Cada Execution SHALL tener un timeout (30 minutos por defecto, configurable por Custom Command). Al superarlo, el sistema MUST detener el árbol de procesos y la Execution MUST terminar en `TIMEOUT`.

#### Scenario: Ejecución que supera el timeout

- **WHEN** el proceso sigue corriendo al cumplirse el timeout
- **THEN** el proceso se detiene y la Execution termina en `TIMEOUT` con un mensaje que indica el tiempo límite

### Requirement: Resultados normalizados

El sistema SHALL convertir los reportes del framework a un resultado normalizado con `total`, `passed`, `failed`, `skipped`, `flaky`, `durationMs` y `source`. Solo MUST considerar reportes generados por la ejecución actual, ignorando reportes anteriores que sigan en disco. Hoy el único formato soportado es JUnit XML (directorios `surefire-reports`, `failsafe-reports` y resultados de test de Gradle).

#### Scenario: Reportes antiguos en disco

- **WHEN** existen reportes JUnit XML de una ejecución anterior y la actual no genera ninguno
- **THEN** la Execution no tiene resultado normalizado

### Requirement: Artifacts de la ejecución

El sistema SHALL recolectar al terminar los artifacts conocidos del framework del proyecto (reportes HTML, capturas, videos, etc.), copiarlos a un directorio propio de la Execution y permitir descargarlos (`GET /api/executions/jobs/:id/artifacts/:index/download`).

#### Scenario: Descargar un artifact

- **WHEN** el usuario descarga un artifact listado en una Execution terminada
- **THEN** el sistema devuelve el archivo como adjunto, o `404` si ya no existe en disco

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
