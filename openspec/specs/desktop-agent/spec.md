# desktop-agent Specification

## Purpose

App de escritorio de Qualnexa: una ventana alrededor del motor que lo lanza, autoriza una carpeta y muestra lo que el motor descubre en ella.

## Requirements

### Requirement: La app lanza y vigila el motor

Al abrirse, la app SHALL lanzar el motor que lleva dentro, comprobar la versión del protocolo y mostrar su estado y su versión. Si no arranca, no se entiende con él o deja de responder, MUST mostrar el motivo y ofrecer reintentar, nunca una ventana en blanco.

#### Scenario: Motor listo

- **WHEN** se abre la app
- **THEN** muestra el motor listo y su versión, y permite elegir una carpeta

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

Solo SHALL autorizarse la carpeta que la persona elige en la ventana del sistema, guardada con su ruta real. La página MUST NOT poder indicar rutas. SHALL rechazarse lo que no exista, no sea carpeta, sea el disco entero o contenga la carpeta personal, y MUST NOT leerse nada fuera de ella, tampoco por enlaces. Si después desaparece o pasa a ser un enlace, deja de estar autorizada.

#### Scenario: Cancelar

- **WHEN** la persona cierra la ventana del sistema sin elegir
- **THEN** no cambia nada

#### Scenario: Enlace que sale

- **WHEN** la carpeta contiene un enlace que lleva fuera de ella
- **THEN** se rechaza y se dice cuál es

### Requirement: Mostrar lo descubierto

La app SHALL mostrar proyecto, ruta, framework, runtime, build tool y número de tests tal como los da el motor. Lo que no se detecte MUST decirse, sin inventar valores.

#### Scenario: Proyecto real

- **WHEN** se elige la carpeta de un proyecto de Playwright
- **THEN** muestra Playwright y cuántos tests y specs tiene

#### Scenario: Sin framework

- **WHEN** la carpeta no tiene un framework conocido
- **THEN** muestra ese motivo y permite elegir otra

### Requirement: Conectar con Allow

La app SHALL pedir la conexión y abrir el navegador en la página donde se permite, sin que la persona copie nada. La credencial MUST NOT viajar en la dirección. SHALL poder cancelarse, y si caduca o se rechaza MUST decirlo y permitir otra solicitud nueva.

#### Scenario: Permitido

- **WHEN** un administrador pulsa Allow
- **THEN** la app queda conectada sin más pasos

#### Scenario: Caducado

- **WHEN** nadie responde en 5 minutos
- **THEN** la app dice que caducó y reintentar crea otra solicitud

### Requirement: Identidad y credencial

El equipo SHALL tener una identidad aleatoria propia, que no cambia al reiniciar ni con el nombre del equipo. La credencial MUST guardarse solo en el almacén seguro del sistema; si no existe, solo en memoria y diciéndolo. MUST NOT aparecer en archivos, logs ni en la página.

#### Scenario: Abrir de nuevo

- **WHEN** se cierra y se abre la app ya permitida
- **THEN** se conecta sola, como el mismo equipo y sin navegador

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
