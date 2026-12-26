## MODIFIED Requirements

### Requirement: Modo nube

Con `QUALNEXA_HOSTED=true`, el sistema SHALL ofrecer solo las rutas de una lista explícita y responder 403 a las demás. El servidor MUST NOT ejecutar procesos de proyectos, listar carpetas, analizar rutas, recibir proyectos ni leer o editar su código: los tests solo se ejecutan en equipos conectados o en GitHub. Sin esa variable, el comportamiento local MUST ser el mismo.

#### Scenario: Ejecutar en la nube

- **WHEN** una persona con sesión, incluso `ADMIN`, pide ejecutar un proyecto que no es de un equipo conectado ni de GitHub, explorar carpetas o subir un proyecto
- **THEN** recibe 403 con el código `not_in_hosted_mode` y no se inicia ningún proceso

#### Scenario: Ruta nueva

- **WHEN** se añade una ruta a la API sin incluirla en la lista
- **THEN** en modo nube responde 403

### Requirement: Interfaz en la nube

La interfaz SHALL ocultar en modo nube las acciones que no existen y explicar cómo conectar un equipo, GitHub o el CI en su lugar. Settings MUST NOT mostrar rutas ni herramientas del servidor.

#### Scenario: Añadir un proyecto

- **WHEN** alguien añade un proyecto en la nube
- **THEN** elige entre un proyecto de su equipo, un workflow de GitHub o recibir resultados de su CI, y ve cómo hacerlo
