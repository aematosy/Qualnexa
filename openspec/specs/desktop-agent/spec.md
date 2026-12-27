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
