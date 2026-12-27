# space-limits Specification

## Purpose

Limitar cuánto usa cada espacio del servidor compartido, avisar al llegar al límite y no perder resultados por ello.

## Requirements

### Requirement: Límites por espacio

Cada espacio, salvo el inicial, SHALL tener un máximo de proyectos (5), equipos (2), ejecuciones al mes (200) y a la vez (1), que el dueño puede cambiar. El servidor MUST comprobarlos antes de guardar y responder 409 con el motivo. Bajar un límite MUST NOT borrar proyectos, equipos ni ejecuciones.

#### Scenario: Sin sitio para otro proyecto

- **WHEN** un espacio con 5 proyectos intenta añadir otro
- **THEN** la respuesta es 409, dice el límite y no se crea

#### Scenario: Una ejecución a la vez

- **WHEN** un espacio con una ejecución en curso pide otra
- **THEN** la respuesta es 409 y la que está en curso sigue

#### Scenario: Espacio inicial

- **WHEN** el espacio inicial supera cualquiera de esas cifras
- **THEN** todo sigue funcionando sin límite

#### Scenario: Dos pedidos a la vez

- **WHEN** un espacio con un solo sitio libre pide dos proyectos al mismo tiempo
- **THEN** se crea uno solo

### Requirement: Archivos y logs limitados

Un espacio con límites SHALL guardar por defecto hasta 500 MB de archivos y 10 MB de log por ejecución, durante 14 días. Si un archivo no cabe, el sistema SHALL conservar el resultado sin él y decirlo en el log. Pasados los días, SHALL borrar archivos y logs, y MUST conservar la ejecución, sus resultados y sus métricas.

#### Scenario: Almacenamiento lleno

- **WHEN** termina una ejecución y su video no cabe en el espacio
- **THEN** se guardan sus resultados y los archivos que caben, y el log nombra el que falta

#### Scenario: Archivos antiguos

- **WHEN** una ejecución de un espacio con límites cumple 15 días
- **THEN** se borran sus archivos y su log, y los del espacio inicial no

### Requirement: Uso visible

Un `ADMIN` SHALL ver en Settings lo que usa su espacio y el máximo de cada cosa. El espacio inicial SHALL ver su uso y que no tiene límites.

#### Scenario: Ver el uso

- **WHEN** un administrador abre Settings → Usage
- **THEN** ve proyectos, equipos, ejecuciones del mes y en curso, y almacenamiento, con su máximo
