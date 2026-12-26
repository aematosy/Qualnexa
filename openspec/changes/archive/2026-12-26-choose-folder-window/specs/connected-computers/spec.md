## ADDED Requirements

### Requirement: Elegir la carpeta en el explorador de archivos

Un `ADMIN` SHALL poder pedir desde la página que un equipo conectado abra su explorador de archivos. Quien está delante elige la carpeta: con un proyecto se añade; con varios se ofrecen para elegir. La página MUST NOT enviar rutas ni recibir la ruta absoluta. Si no se puede leer o no tiene tests, SHALL explicarse.

#### Scenario: Carpeta de un proyecto

- **WHEN** un `ADMIN` pulsa elegir carpeta y elige la de un proyecto
- **THEN** el proyecto se añade y se abre en Qualnexa

#### Scenario: Ventana cerrada sin elegir

- **WHEN** se cierra la ventana o nadie responde en 5 minutos
- **THEN** no se añade nada y se puede volver a intentar

#### Scenario: Equipo ocupado o apagado

- **WHEN** el equipo está apagado o ejecutando tests
- **THEN** no se abre ninguna ventana y se dice el motivo
