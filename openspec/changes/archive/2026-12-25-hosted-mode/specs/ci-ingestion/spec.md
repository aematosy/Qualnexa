## ADDED Requirements

### Requirement: Publicaciones con límite y reintento

En modo nube, el sistema SHALL limitar las publicaciones de cada proyecto por minuto y responder 429 con `Retry-After` al superarlo. El script de publicación SHALL reintentar cuando el servidor no responde, está despertando o pide esperar, sin crear ejecuciones duplicadas.

#### Scenario: Servidor dormido

- **WHEN** el CI publica mientras el servidor despierta
- **THEN** el script reintenta y la ejecución aparece una sola vez
