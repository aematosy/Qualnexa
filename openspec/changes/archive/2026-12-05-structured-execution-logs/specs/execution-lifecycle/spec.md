# Spec Delta

## MODIFIED Requirements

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

### Requirement: Persistencia de ejecuciones

Cada Execution SHALL guardarse en almacenamiento persistente al crearse y en cada cambio de estado, incluido el estado final con su exit code, resultado normalizado, artifacts y error. Sus entradas de log MUST guardarse a intervalos de pocos segundos mientras está `RUNNING` y completas al terminar. Una Execution terminada y su log MUST poder consultarse después de reiniciar el backend, con la misma información que antes del reinicio.

#### Scenario: Ejecución terminada tras un reinicio

- **WHEN** una Execution terminó y después el backend se reinicia
- **THEN** `GET /api/executions/jobs/:id` devuelve su estado final, resultado y artifacts, y `GET /api/executions/jobs/:id/logs` devuelve todas sus entradas

#### Scenario: Artifacts tras un reinicio

- **WHEN** una Execution terminada tiene artifacts y el backend se reinicia
- **THEN** sus artifacts siguen listados y descargables

## ADDED Requirements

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
