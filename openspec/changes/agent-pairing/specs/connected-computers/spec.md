## ADDED Requirements

### Requirement: Permitir el equipo de un Agent

Una solicitud SHALL durar 5 minutos, servir una sola vez y pertenecer al Agent que la hizo. Solo un administrador con sesión MUST poder permitirla, viendo antes nombre, sistema y versión. Permitir de nuevo un equipo conocido SHALL mantenerlo como el mismo, con una credencial nueva que anula la anterior.

#### Scenario: Reutilizar

- **WHEN** se permite una solicitud ya usada, caducada o inexistente
- **THEN** se rechaza y no cambia ningún equipo

#### Scenario: Sin permiso

- **WHEN** un miembro que no es administrador abre la solicitud
- **THEN** no puede permitirla

### Requirement: Presencia del Agent

Un equipo SHALL estar en línea solo con un heartbeat de los últimos 60 segundos, y desconectado en cuanto la app se cierra bien. El estado del motor MUST mostrarse aparte. Los heartbeats MUST NOT incluir carpetas ni proyectos, ni escribir en la base si nada cambió.

#### Scenario: Agent matado

- **WHEN** pasan 60 segundos sin heartbeat
- **THEN** el equipo figura desconectado, con cuándo se vio por última vez

#### Scenario: Motor muerto

- **WHEN** muere el motor con la app abierta
- **THEN** el equipo sigue en línea y su motor figura con error

### Requirement: Tabla de equipos

Settings → Computers SHALL mostrar equipo, sistema, versión del Agent, motor, estado y última vez visto, y permitir desconectar. Un equipo con Agent desconectado MUST seguir visible como tal, y su credencial MUST dejar de valer al momento.

#### Scenario: Desconectar

- **WHEN** un administrador desconecta un equipo
- **THEN** su siguiente heartbeat se rechaza y la fila lo muestra desconectado
