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

Sin permiso para el código, ningún mensaje, log o análisis MUST entregar las líneas de código reconocibles que contengan. Las carpetas de la computadora MUST NOT salir nunca. El código se pide por test del catálogo, nunca por ruta.

#### Scenario: Error con fragmento

- **WHEN** un fallo incluye las líneas del test que falló
- **THEN** la aplicación recibe el error con esas líneas ocultas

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
