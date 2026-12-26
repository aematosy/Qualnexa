## MODIFIED Requirements

### Requirement: Qué comparte un equipo

Un equipo SHALL compartir solo los proyectos que su usuario indicó o que un `ADMIN` eligió, y de ellos solo el catálogo de tests y las herramientas que usan. Ese catálogo MUST NOT llevar rutas absolutas ni código fuente. Los cambios en sus tests SHALL aparecer sin intervención.

#### Scenario: Dejar de compartir

- **WHEN** el usuario deja de compartir una carpeta
- **THEN** su proyecto ya no se puede ejecutar y su histórico sigue visible

## ADDED Requirements

### Requirement: Elegir proyectos desde la página

El usuario de un equipo SHALL poder autorizar una carpeta general. El equipo ofrece los proyectos con tests que hay en ella, con su nombre, framework y ruta desde esa carpeta. Un `ADMIN` SHALL poder añadir uno y dejar de compartirlo desde la página. El equipo MUST aceptar solo proyectos que él mismo ofreció.

#### Scenario: Añadir un proyecto

- **WHEN** un `ADMIN` elige uno de los proyectos encontrados con el equipo encendido
- **THEN** aparece en Projects y se puede ejecutar, sin tocar el equipo

#### Scenario: Equipo apagado

- **WHEN** el equipo está apagado
- **THEN** no se puede añadir y se explica que hay que encenderlo
