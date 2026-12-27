# execution-lifecycle Specification

## Purpose

Define cómo Qualnexa crea, ejecuta, observa, cancela y cierra una ejecución (Execution) de cualquier proyecto registrado, independientemente de su framework, y cómo decide su estado final.

## Requirements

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

### Requirement: Resolución genérica del comando

El sistema SHALL resolver el proceso a ejecutar (ejecutable, argumentos, directorio de trabajo, variables de entorno y timeout) sin lógica específica de framework en el núcleo. Si el proyecto tiene un Custom Command configurado, MUST usarlo. Si no, MUST usar el adapter de build tool que soporte el proyecto (hoy Maven y Gradle). Si ninguno aplica, la Execution MUST terminar en `ERROR` indicando que se configure un Custom Command.

#### Scenario: Custom Command tiene prioridad

- **WHEN** el proyecto tiene un Custom Command configurado
- **THEN** la Execution ejecuta ese comando en el directorio de trabajo configurado o, si no hay, en la raíz del proyecto

#### Scenario: Proyecto sin receta de ejecución

- **WHEN** el proyecto no tiene Custom Command ni un adapter de build tool que lo soporte
- **THEN** la Execution termina en `ERROR` con un mensaje que indica configurar un Custom Command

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

### Requirement: Origen de la ejecución

Toda Execution SHALL registrar su origen (`trigger`): `MANUAL`, `SCHEDULED`, `API`, `CI` o `RETRY`. Las ejecuciones iniciadas desde la UI MUST registrarse como `MANUAL`.

#### Scenario: Ejecución lanzada desde la UI

- **WHEN** el usuario ejecuta un proyecto desde la interfaz
- **THEN** la Execution tiene `trigger` igual a `MANUAL`

### Requirement: Logs de la ejecución

El sistema SHALL registrar el log de cada Execution como una secuencia ordenada de entradas, una por línea, cada una con número de secuencia creciente (desde 1), timestamp, stream (`stdout`, `stderr` o `system`) y texto. La salida del proceso MUST quedar disponible mientras la Execution está `RUNNING` y MUST conservarse cuando termina.

#### Scenario: Logs visibles durante la ejecución

- **WHEN** una Execution está en `RUNNING` y el proceso escribe una línea en stdout o stderr
- **THEN** la siguiente consulta de logs incluye esa línea con su stream y su timestamp

#### Scenario: Salida sin salto de línea final

- **WHEN** el proceso termina habiendo escrito texto sin salto de línea al final
- **THEN** ese texto aparece como la última entrada de su stream

#### Scenario: Orden entre streams

- **WHEN** el proceso escribe alternando stdout y stderr
- **THEN** las entradas conservan el orden en que Qualnexa recibió cada línea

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

### Requirement: Timeout

Cada Execution SHALL tener un timeout (30 minutos por defecto, configurable por Custom Command). Al superarlo, el sistema MUST detener el árbol de procesos y la Execution MUST terminar en `TIMEOUT`.

#### Scenario: Ejecución que supera el timeout

- **WHEN** el proceso sigue corriendo al cumplirse el timeout
- **THEN** el proceso se detiene y la Execution termina en `TIMEOUT` con un mensaje que indica el tiempo límite

### Requirement: Resultados normalizados

El sistema SHALL convertir los reportes JUnit XML del framework a un resultado normalizado (`total`, `passed`, `failed`, `skipped`, `flaky`, `durationMs`, `source`), buscándolos en el proyecto, en su directorio de build si lo declara fuera y en el directorio de reportes de la ejecución. Solo MUST considerar reportes generados por la ejecución actual.

#### Scenario: Reportes antiguos en disco

- **WHEN** existen reportes JUnit XML de una ejecución anterior y la actual no genera ninguno
- **THEN** la Execution no tiene resultado normalizado

#### Scenario: Directorio de build fuera del proyecto

- **WHEN** el `pom.xml` declara `<build><directory>` fuera del proyecto (por ejemplo `${user.home}/.cache/maven-builds/${project.artifactId}`) y la ejecución genera allí sus reportes JUnit
- **THEN** la Execution tiene resultado normalizado a partir de esos reportes

#### Scenario: Reporte en el directorio de la ejecución

- **WHEN** el framework escribe su JUnit XML en el directorio de reportes que Qualnexa le indicó para esa ejecución
- **THEN** la Execution tiene resultado normalizado a partir de ese reporte

### Requirement: Artifacts de la ejecución

El sistema SHALL recolectar al terminar los artifacts conocidos del framework del proyecto (reportes HTML, capturas, videos, etc.), guardarlos como propios de la Execution y permitir descargarlos (`GET /api/executions/jobs/:id/artifacts/:index/download`). Solo MUST incluir archivos creados o reescritos por esa ejecución y los recursos que sus reportes necesitan. Si no hay HTML en las carpetas habituales, SHALL buscar en el proyecto las páginas que escribió la ejecución.

#### Scenario: Reporte en una carpeta propia del proyecto

- **WHEN** un proyecto de REST Assured escribe `target/reports/extent-report.html`
- **THEN** la ejecución lo ofrece como su reporte HTML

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

### Requirement: Mensajes del runner en el log

El sistema SHALL añadir al log entradas con stream `system` para los hitos de la ejecución: creación en cola, comando y directorio de trabajo resueltos, JDK aplicada (si hay), proceso iniciado, cancelación solicitada, timeout alcanzado, código de salida, resumen de resultados y estado final con su causa. Estas entradas MUST NOT incluir valores de variables de entorno.

#### Scenario: Ejecución completa

- **WHEN** una Execution termina en `FAILED` con resultados parseados
- **THEN** su log incluye, en orden, entradas `system` de cola, comando, inicio del proceso, código de salida, resumen de resultados y estado final `FAILED`

#### Scenario: El proceso no puede arrancar

- **WHEN** el ejecutable configurado no existe
- **THEN** el log termina con una entrada `system` de estado final `ERROR` que explica la causa

#### Scenario: Variables de entorno del Custom Command

- **WHEN** el Custom Command define variables de entorno
- **THEN** ninguna entrada `system` contiene sus valores

### Requirement: Consulta incremental de logs

El sistema SHALL exponer `GET /api/executions/jobs/:id/logs?after=<seq>&limit=<n>`, que devuelve, en orden, las entradas con secuencia mayor que `after` (0 por defecto), hasta `limit` (1000 por defecto, 5000 como máximo), junto con la última secuencia devuelta, si quedan más entradas y si la Execution ya terminó. `GET /api/executions/jobs/:id` MUST NOT incluir el contenido del log.

#### Scenario: Leer solo lo nuevo

- **WHEN** el cliente pide los logs con `after` igual a la última secuencia que ya tiene
- **THEN** recibe solo las entradas posteriores, o una lista vacía si no hay nuevas

#### Scenario: Log más largo que el límite

- **WHEN** quedan más entradas que `limit` después de `after`
- **THEN** la respuesta trae `limit` entradas e indica que hay más

#### Scenario: Parámetros inválidos o ejecución inexistente

- **WHEN** `after` o `limit` no son enteros válidos, o la Execution no existe
- **THEN** el sistema responde `400` o `404` respectivamente

### Requirement: Límite de tamaño del log

El sistema SHALL limitar el log de cada Execution a 200.000 entradas y cada entrada a 16 KB de texto (las líneas más largas se dividen en varias entradas). Al alcanzar el límite de entradas MUST añadir una entrada `system` que lo indique y descartar el resto de la salida, sin afectar a la ejecución ni a su estado final.

#### Scenario: Proceso muy verboso

- **WHEN** el proceso escribe más líneas de las permitidas
- **THEN** el log conserva las primeras, termina con una entrada `system` de log truncado y la Execution sigue hasta su estado final normal

### Requirement: Resultados por test

El resultado normalizado SHALL incluir cada test ejecutado con su suite, nombre, estado (`PASSED`, `FAILED`, `SKIPPED` o `FLAKY`) y duración, y para los que fallan su mensaje, stacktrace y categoría de fallo. Los textos MUST guardarse con las entidades XML decodificadas.

#### Scenario: Test fallido de Pytest

- **WHEN** una ejecución de Pytest tiene un test cuyo assert falla
- **THEN** su resultado tiene estado `FAILED`, categoría `ASSERTION` y un mensaje con saltos de línea reales en lugar de `&#10;`

#### Scenario: Test omitido

- **WHEN** un test se marca como omitido en el JUnit XML
- **THEN** su resultado tiene estado `SKIPPED` y no aparece entre los fallos

### Requirement: Enlace de resultados con el catálogo

Cada resultado por test SHALL enlazarse con el test del catálogo planificado en esa ejecución (`catalogTestId`) cuando la correspondencia sea única, y entonces MUST llevar las etiquetas de ese test. Si ningún test planificado corresponde, o corresponden varios, el resultado MUST quedar sin enlazar y conservar sus propias etiquetas.

#### Scenario: Pytest parametrizado

- **WHEN** se ejecuta `tests/test_cart.py::test_total_parametrized` con 2 parámetros
- **THEN** los 2 resultados se enlazan con `tests/test_cart.py::test_total_parametrized` y llevan sus etiquetas

#### Scenario: Playwright dentro de un describe

- **WHEN** se ejecuta el test `computes shipping @smoke` del describe `checkout` en `tests/checkout.spec.ts`
- **THEN** su resultado se enlaza con `tests/checkout.spec.ts:<línea>` y lleva la etiqueta `@smoke`

#### Scenario: Karate por línea

- **WHEN** Karate reporta el scenario `[1:9] Crear una reserva aislada` de `features/api/create-booking`
- **THEN** su resultado se enlaza con el test del catálogo `…/features/api/create-booking.feature:9`

#### Scenario: Correspondencia ambigua

- **WHEN** dos tests planificados del mismo archivo tienen el mismo título y el reporte no indica la línea
- **THEN** sus resultados quedan sin enlazar

#### Scenario: Ejecución anterior al enlace

- **WHEN** se consulta una ejecución guardada antes de este cambio
- **THEN** sus resultados se devuelven igual que antes, sin `catalogTestId`

#### Scenario: Ejemplos de un Scenario Outline de Karate

- **WHEN** Karate reporta `[1.2:14] Filtrar reservas desde CSV - lastname=Brown`, una fila de Examples del outline declarado en la línea 7
- **THEN** su resultado se enlaza con `…/csv-data-driven.feature:7`

### Requirement: Ejecuciones sin resultados

`PASSED` MUST exigir resultados parseados con al menos un test no omitido; el exit code 0 por sí solo MUST NOT bastar. Un proceso que termina bien sin resultados que prueben que se ejecutaron tests SHALL terminar en `NO_RESULTS`, con ciclo de vida `COMPLETED`.

#### Scenario: Comando que no ejecuta tests

- **WHEN** un Custom Command termina con exit code 0 sin generar ningún reporte
- **THEN** la Execution termina en `NO_RESULTS` con ciclo de vida `COMPLETED`, nunca en `PASSED`

#### Scenario: Todos los tests omitidos

- **WHEN** el reporte lista 2 tests, los 2 omitidos, y el exit code es 0
- **THEN** la Execution termina en `NO_RESULTS` indicando que se omitieron todos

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
