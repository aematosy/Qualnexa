## ADDED Requirements

### Requirement: Espacio de un equipo

Un equipo SHALL pertenecer al espacio de quien lo permitió y solo recibir ejecuciones de ese espacio. Si lo permite una cuenta de otro espacio, SHALL desconectarse del anterior, que conserva sus proyectos e histórico.

#### Scenario: El mismo equipo con otra cuenta

- **WHEN** una cuenta de otro espacio permite un equipo ya conectado
- **THEN** pasa a ese espacio y el anterior lo ve desconectado, con su histórico intacto
