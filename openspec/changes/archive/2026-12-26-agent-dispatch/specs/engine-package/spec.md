## MODIFIED Requirements

### Requirement: Contrato con el Agent

El motor SHALL atender al Agent con un JSON por línea en su entrada y salida estándar, cada uno con versión, identificador, tipo y fecha. MUST NOT abrir puertos, ni escribir en esa salida su log, ni la credencial en ningún sitio. Ante otra versión SHALL responder un error y terminar; ante un mensaje inválido, responder un error y seguir. Al cerrarse su entrada SHALL cancelar lo que ejecuta, contarlo y terminar.

#### Scenario: Otra versión

- **WHEN** el Agent saluda con otra versión del protocolo
- **THEN** el motor responde `PROTOCOL_MISMATCH` y termina

#### Scenario: Carpeta fuera de la autorizada

- **WHEN** se pide leer una carpeta que no está dentro de las elegidas
- **THEN** el motor la rechaza y no la lee
