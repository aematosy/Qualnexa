# ai-app-access Specification

## Purpose

Que cada aplicación de IA conectada lea solo lo permitido, de un solo espacio, y quede registrado.

## Requirements

### Requirement: Versiones del protocolo

El MCP SHALL atender 2026-07-28 sin sesión ni `initialize`, y las versiones anteriores ya publicadas mientras haya aplicaciones que las usen, con código separado. Una versión desconocida o unas cabeceras que no coinciden con el cuerpo MUST fallar de forma explícita.

#### Scenario: Aplicación anterior

- **WHEN** una aplicación conectada antes sigue usando 2025-11-25
- **THEN** lista y consulta como siempre, sin volver a conectarse

#### Scenario: Versión desconocida

- **WHEN** llega una versión que no existe
- **THEN** recibe 400 y la lista de las que sirven

### Requirement: Aislamiento por MCP

La identidad y el espacio MUST salir solo del token. Ningún argumento SHALL servir como prueba de permiso. Pedir algo de otro espacio MUST responder igual que pedir algo que no existe.

#### Scenario: Ejecución de otra persona

- **WHEN** una aplicación pide una ejecución, un informe, un log, un test o el código de otro espacio
- **THEN** recibe que no existe, y en su actividad queda como denegado

### Requirement: Permisos por capacidad

Leer proyectos, ejecuciones, informes y evidencias SHALL ser permisos distintos, y una aplicación MUST ver solo las herramientas de los suyos. MUST NOT existir un permiso para todo. Leer el código SHALL ser un permiso aparte, apagado por defecto, que la persona da y quita sin volver a conectar.

#### Scenario: Código sin permiso

- **WHEN** una aplicación sin ese permiso pide código
- **THEN** se rechaza y se le dice qué permiso falta

### Requirement: Código y carpetas en los resultados

El MCP SHALL entregar un resultado propio, con campos definidos, construido desde el dato guardado sin cambiarlo. Sin permiso para el código, MUST NOT entregar texto libre de errores, logs o análisis: solo hechos reconocidos. Carpetas de la computadora, variables, secretos, HTML e informes en bruto MUST NOT salir nunca. El código se pide por test del catálogo, nunca por ruta.

#### Scenario: Error con fragmento

- **WHEN** un fallo incluye las líneas del test que falló
- **THEN** la aplicación recibe qué pasó, los valores numéricos, el archivo y la línea, sin esas líneas

#### Scenario: Contenido que no se reconoce

- **WHEN** un error, un log o un análisis trae un texto que Qualnexa no reconoce
- **THEN** ese texto no sale, y se dice que hay algo sin detalle

### Requirement: Token propio

Solo SHALL aceptarse un token emitido por este Qualnexa para esta dirección, vigente y de una conexión activa, y solo en la cabecera. MUST NOT enviarse a otros servicios ni escribirse en registros.

#### Scenario: Token de otro servicio

- **WHEN** llega un token de GitHub, de Google o de otra dirección
- **THEN** la respuesta es 401

### Requirement: Límites por aplicación, persona y espacio

Las llamadas SHALL tener un límite por minuto para cada aplicación, persona y espacio, y uno menor para cada herramienta que lee mucho.

#### Scenario: Consulta pesada repetida

- **WHEN** una aplicación pide logs sin parar
- **THEN** se le pide esperar, y las consultas ligeras siguen respondiendo

### Requirement: Identidad de la aplicación

El MCP SHALL preferir CIMD y mantener DCR para clientes anteriores. El documento de CIMD MUST leerse solo de una dirección pública `https`, sin redirecciones y con tope de tamaño y tiempo. La pantalla de permiso MUST mostrar el dominio solo cuando está comprobado.

#### Scenario: Aplicación con CIMD

- **WHEN** una aplicación se presenta con la dirección de su documento
- **THEN** la persona ve su nombre y su dominio antes de permitir

#### Scenario: Aplicación sin CIMD

- **WHEN** una aplicación solo sabe registrarse por DCR
- **THEN** se conecta como antes, sin dominio

### Requirement: Una conexión por aplicación

Una persona SHALL tener una sola conexión por identidad de aplicación, con sus permisos, estado y último uso. Pedir más permisos MUST cambiar esa conexión, no crear otra. Lo que la persona permitió MUST conservarse, también al desconectar. Pasar de DCR a CIMD MUST NOT sumar permisos.

#### Scenario: Pedir más

- **WHEN** una aplicación conectada pide leer el código y la persona lo permite
- **THEN** sigue habiendo una fila, con el permiso nuevo y el cambio en su historial

#### Scenario: Vuelve con identidad comprobada

- **WHEN** una aplicación conectada por DCR vuelve con CIMD al mismo sitio
- **THEN** queda una fila con el historial de las dos
