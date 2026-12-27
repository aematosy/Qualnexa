# desktop-agent Specification

## Purpose

App de escritorio de Qualnexa: conecta el equipo, sigue en segundo plano y vigila el motor, que ejecuta lo que se pide desde la web.

## Requirements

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

### Requirement: Ningún proceso queda al cerrar

El motor MUST terminar con la app, tanto si se cierra como si se mata, también mientras lee una carpeta.

#### Scenario: App matada

- **WHEN** el sistema mata la app
- **THEN** el motor termina solo

### Requirement: Carpeta autorizada

Cuando se pide en Qualnexa, la app SHALL abrir la ventana del sistema para elegir una carpeta, sin mostrar la suya. Ni la web ni la página MUST poder indicar rutas. SHALL rechazarse lo que no exista, no sea carpeta, sea el disco entero o contenga la carpeta personal, y MUST NOT leerse nada fuera de lo elegido, tampoco por enlaces.

#### Scenario: Cancelar

- **WHEN** la persona cierra la ventana del sistema sin elegir
- **THEN** no cambia nada y la web lo dice

#### Scenario: Enlace que sale

- **WHEN** la carpeta contiene un enlace que lleva fuera de ella
- **THEN** se rechaza y la web dice cuál es

### Requirement: Conectar con Allow

La app SHALL pedir la conexión y abrir el navegador en la página donde se permite, sin que la persona copie nada. La credencial MUST NOT viajar en la dirección. SHALL poder cancelarse, y si caduca o se rechaza MUST decirlo y permitir otra solicitud nueva.

#### Scenario: Permitido

- **WHEN** un administrador pulsa Allow
- **THEN** la app queda conectada sin más pasos

#### Scenario: Caducado

- **WHEN** nadie responde en 5 minutos
- **THEN** la app dice que caducó y reintentar crea otra solicitud

#### Scenario: Desde la web

- **WHEN** en macOS se pulsa Connect en la web
- **THEN** Allow aparece en esa misma pestaña, sin la ventana del Agent ni otro navegador

### Requirement: Identidad y credencial

El equipo SHALL tener una identidad aleatoria propia, que no cambia al reiniciar ni con el nombre del equipo. La credencial MUST guardarse solo en el almacén seguro del sistema; si no existe, solo en memoria y diciéndolo. MUST NOT aparecer en archivos, logs ni en la página.

#### Scenario: Abrir de nuevo

- **WHEN** se cierra y se abre la app ya permitida
- **THEN** se conecta sola, como el mismo equipo y sin navegador

#### Scenario: Versión nueva en macOS

- **WHEN** se abre por primera vez una versión nueva del Agent en un Mac
- **THEN** macOS no pide la contraseña del llavero, y tras permitirla en Qualnexa es el mismo equipo con sus proyectos

### Requirement: Reconexión

Si Qualnexa no responde, la app SHALL reintentar con esperas crecientes de hasta un minuto, sin pedir permiso otra vez ni crear otro equipo. MUST NOT haber más de un heartbeat a la vez.

#### Scenario: Corte de red

- **WHEN** Qualnexa deja de responder y vuelve
- **THEN** la app vuelve a estar conectada como el mismo equipo

### Requirement: Equipo revocado

Cuando Qualnexa ya no reconoce la credencial, la app MUST borrarla, dejar de enviar heartbeats y ofrecer conectar de nuevo. MUST NOT borrar carpetas ni proyectos. Una respuesta que no sea de Qualnexa MUST NOT contar como revocación.

#### Scenario: Revocado y reabierto

- **WHEN** se desconecta en la web y se vuelve a abrir la app
- **THEN** sigue sin conectar hasta otro Allow

#### Scenario: Eligiendo una carpeta

- **WHEN** se desconecta en la web con la ventana de carpetas abierta
- **THEN** esa ventana se cierra y la siguiente petición abre otra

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
