# hosted-mode Specification

## Purpose

Publicar Qualnexa en internet para un equipo sin exponer el servidor: qué ofrece y qué bloquea, qué exige para arrancar, cómo se protege y cómo se recuperan los datos.

## Requirements

### Requirement: Modo nube

Con `QUALNEXA_HOSTED=true`, el sistema SHALL ofrecer solo las rutas de una lista explícita y responder 403 a las demás. El servidor MUST NOT ejecutar procesos de proyectos, listar carpetas, analizar rutas, recibir proyectos ni leer o editar su código: los tests solo se ejecutan en equipos conectados o en GitHub. Sin esa variable, el comportamiento local MUST ser el mismo.

#### Scenario: Ejecutar en la nube

- **WHEN** una persona con sesión, incluso `ADMIN`, pide ejecutar un proyecto que no es de un equipo conectado ni de GitHub, explorar carpetas o subir un proyecto
- **THEN** recibe 403 con el código `not_in_hosted_mode` y no se inicia ningún proceso

#### Scenario: Ruta nueva

- **WHEN** se añade una ruta a la API sin incluirla en la lista
- **THEN** en modo nube responde 403

### Requirement: Arranque en la nube

En modo nube, el backend SHALL exigir `DATABASE_URL`, `QUALNEXA_SECRET_KEY`, `QUALNEXA_ADMIN_EMAILS`, el correo, una dirección pública HTTPS y un almacén S3 o un directorio de datos indicado de forma explícita. Si falta algo, MUST no arrancar y MUST nombrar todo lo que falta sin mostrar valores.

#### Scenario: Faltan variables

- **WHEN** faltan el correo y los administradores
- **THEN** el backend no arranca y el mensaje nombra ambos

### Requirement: Una sola dirección

En modo nube, el backend SHALL servir la web compilada y la API desde la misma dirección, con cookies seguras y cabeceras que impidan incrustarla en otra web o cargar código ajeno. Una ruta de API desconocida MUST responder JSON, no la web.

#### Scenario: Abrir la aplicación

- **WHEN** alguien abre la dirección pública
- **THEN** recibe la web y sus peticiones van a la misma dirección

### Requirement: Interfaz en la nube

La interfaz SHALL ocultar en modo nube las acciones que no existen y explicar cómo conectar un equipo, GitHub o el CI en su lugar. Settings MUST NOT mostrar rutas ni herramientas del servidor.

#### Scenario: Añadir un proyecto

- **WHEN** alguien añade un proyecto en la nube
- **THEN** elige entre un proyecto de su equipo, un workflow de GitHub o recibir resultados de su CI, y ve cómo hacerlo

### Requirement: Direcciones externas

En modo nube, las conexiones a direcciones configurables SHALL usar HTTPS, dirigirse solo a direcciones IP públicas y no seguir redirecciones.

#### Scenario: Dirección interna

- **WHEN** la dirección del proveedor de IA apunta a la red interna del servidor, por IP o por nombre
- **THEN** la conexión se rechaza sin enviarse

### Requirement: Copias de seguridad

En modo nube, el sistema SHALL guardar cada día una copia coherente de la base en el almacén y conservar las 7 últimas. La copia MUST NOT incluir sesiones ni enlaces de un solo uso. Un comando SHALL restaurarla en una base vacía y MUST negarse si la base tiene datos.

#### Scenario: Recuperar la base

- **WHEN** se pierde la base y se restaura la última copia en una nueva
- **THEN** cuentas, proyectos, ejecuciones y ajustes son los de la copia y cada persona vuelve a entrar con su contraseña
