## MODIFIED Requirements

### Requirement: Actividad de las aplicaciones de IA

Cada llamada por MCP SHALL anotar persona, espacio, aplicación, operación, identificador pedido, permiso, resultado, duración, versión e identificador de la petición. También SHALL anotarse conectar, rechazar, desconectar y cambiar el acceso al código. MUST NOT guardar tokens, secretos, preguntas ni contenido. SHALL poder filtrarse por aplicación, operación y resultado.

#### Scenario: Código denegado

- **WHEN** una aplicación sin permiso pide el código de un test
- **THEN** la actividad muestra la aplicación, la operación, el test y Denied

#### Scenario: Insistencia

- **WHEN** una aplicación insiste tras alcanzar un límite
- **THEN** se anota una vez por minuto y regla

#### Scenario: Cambio de permisos

- **WHEN** la persona permite más o menos a una aplicación ya conectada
- **THEN** queda el cambio, con el permiso que se dio o se quitó
