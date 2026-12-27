## ADDED Requirements

### Requirement: Seguir en segundo plano

Tras un Allow, la app SHALL cerrar su ventana sola y seguir trabajando. Cerrar la ventana con el equipo conectado SHALL esconderla, y volver a abrir la app, mostrarla. Quit MUST terminar la app y el motor. Sin conexión permitida, cerrar la ventana SHALL terminarla.

#### Scenario: Recién permitido

- **WHEN** un administrador pulsa Allow
- **THEN** la ventana se cierra sola y el equipo sigue en línea

#### Scenario: Salir

- **WHEN** la persona pulsa Quit con una ejecución en curso
- **THEN** esa ejecución se cancela, el equipo queda desconectado y no queda ningún proceso

### Requirement: Trabajo del motor

La app SHALL dar la credencial al motor solo mientras Qualnexa la acepta, por un canal que no quede en disco, argumentos ni entorno. SHALL mostrar los proyectos y lo que se está ejecutando. Al revocarse el equipo, el motor MUST dejar de trabajar.

#### Scenario: Reintentar

- **WHEN** el motor muere y la persona pulsa Retry
- **THEN** otro motor sigue trabajando con las mismas carpetas y sin otro Allow

## MODIFIED Requirements

### Requirement: La app lanza y vigila el motor

Al abrirse, la app SHALL lanzar el motor que lleva dentro, comprobar la versión del protocolo y mostrar su estado y su versión. Si no arranca, no se entiende con él o deja de responder, MUST mostrar el motivo y ofrecer reintentar, nunca una ventana en blanco.

#### Scenario: Motor listo

- **WHEN** se abre la app
- **THEN** muestra el motor listo y su versión

#### Scenario: Motor incompatible

- **WHEN** el motor habla otra versión del protocolo
- **THEN** la app lo dice, lo termina y no le pide nada

#### Scenario: Motor muerto

- **WHEN** el proceso del motor termina con la app abierta
- **THEN** la app lo muestra y reintentar lanza otro

### Requirement: Carpeta autorizada

Cuando se pide en Qualnexa, la app SHALL abrir la ventana del sistema para elegir una carpeta, sin mostrar la suya. Ni la web ni la página MUST poder indicar rutas. SHALL rechazarse lo que no exista, no sea carpeta, sea el disco entero o contenga la carpeta personal, y MUST NOT leerse nada fuera de lo elegido, tampoco por enlaces.

#### Scenario: Cancelar

- **WHEN** la persona cierra la ventana del sistema sin elegir
- **THEN** no cambia nada y la web lo dice

#### Scenario: Enlace que sale

- **WHEN** la carpeta contiene un enlace que lleva fuera de ella
- **THEN** se rechaza y la web dice cuál es

## REMOVED Requirements

### Requirement: Mostrar lo descubierto

**Reason**: los proyectos y sus tests se ven en la web.
**Migration**: elegir la carpeta en Projects → Add project.
