## ADDED Requirements

### Requirement: Paquete sin ventanas

El paquete MUST NOT incluir la ventana para elegir carpeta del ejecutor instalado. Si Qualnexa la pide, el motor SHALL responder que esta versión no puede abrirla.

#### Scenario: Pedir una carpeta al paquete

- **WHEN** un `ADMIN` pide elegir una carpeta en un equipo que usa el paquete
- **THEN** la página muestra que esa versión no puede abrir la ventana
