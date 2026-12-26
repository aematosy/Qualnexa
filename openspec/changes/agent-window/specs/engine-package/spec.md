## ADDED Requirements

### Requirement: Contrato con el Agent

El motor SHALL atender al Agent con un JSON por línea en su entrada y salida estándar, cada uno con versión del protocolo, identificador, tipo y fecha. MUST NOT abrir puertos ni escribir su log en esa salida. Ante otra versión SHALL responder un error y terminar; ante un mensaje inválido, responder un error y seguir. Al cerrarse su entrada SHALL terminar.

#### Scenario: Otra versión

- **WHEN** el Agent saluda con otra versión del protocolo
- **THEN** el motor responde `PROTOCOL_MISMATCH` y termina

#### Scenario: Carpeta fuera de la autorizada

- **WHEN** se pide leer una carpeta que no está dentro de la autorizada
- **THEN** el motor responde `FOLDER_NOT_ALLOWED` y no la lee
