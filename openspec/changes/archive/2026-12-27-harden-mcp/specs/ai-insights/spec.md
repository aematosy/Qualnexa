## MODIFIED Requirements

### Requirement: Permiso de las aplicaciones de IA

Una aplicación SHALL conectarse con OAuth 2.1 y PKCE, sin copiar tokens: una persona con sesión ve quién lo pide, qué podrá leer y adónde vuelve, y pulsa Allow. La respuesta MUST ir solo a una dirección registrada. El acceso SHALL durar una hora y renovarse con rotación; una renovación antigua usada de nuevo MUST anular la conexión. Desconectarla o desactivar la cuenta MUST cortar el acceso al instante.

#### Scenario: Desconectar

- **WHEN** la persona pulsa Disconnect en una aplicación
- **THEN** la siguiente petición de esa aplicación recibe 401

#### Scenario: Dirección no registrada

- **WHEN** se pide volver a una dirección que la aplicación no registró
- **THEN** no se redirige a nadie y se muestra el error

#### Scenario: Pide leer el código

- **WHEN** una aplicación pide también el código de las pruebas
- **THEN** la persona lo ve apagado y solo se da si lo activa
