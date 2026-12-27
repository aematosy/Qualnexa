## ADDED Requirements

### Requirement: Conectar con Allow

La app SHALL pedir la conexión y abrir el navegador en la página donde se permite, sin que la persona copie nada. La credencial MUST NOT viajar en la dirección. SHALL poder cancelarse, y si caduca o se rechaza MUST decirlo y permitir otra solicitud nueva.

#### Scenario: Permitido

- **WHEN** un administrador pulsa Allow
- **THEN** la app queda conectada sin más pasos

#### Scenario: Caducado

- **WHEN** nadie responde en 5 minutos
- **THEN** la app dice que caducó y reintentar crea otra solicitud

### Requirement: Identidad y credencial

El equipo SHALL tener una identidad aleatoria propia, que no cambia al reiniciar ni con el nombre del equipo. La credencial MUST guardarse solo en el almacén seguro del sistema; si no existe, solo en memoria y diciéndolo. MUST NOT aparecer en archivos, logs ni en la página.

#### Scenario: Abrir de nuevo

- **WHEN** se cierra y se abre la app ya permitida
- **THEN** se conecta sola, como el mismo equipo y sin navegador

### Requirement: Reconexión

Si Qualnexa no responde, la app SHALL reintentar con esperas crecientes de hasta un minuto, sin pedir permiso otra vez ni crear otro equipo. MUST NOT haber más de un heartbeat a la vez.

#### Scenario: Corte de red

- **WHEN** Qualnexa deja de responder y vuelve
- **THEN** la app vuelve a estar conectada como el mismo equipo

### Requirement: Equipo revocado

Cuando Qualnexa ya no reconoce la credencial, la app MUST borrarla, dejar de enviar heartbeats y ofrecer conectar de nuevo. MUST NOT borrar carpetas ni proyectos. Una respuesta que no sea de Qualnexa MUST NOT contar como revocación.

#### Scenario: Revocado y reabierto

- **WHEN** se desconecta en la web y se vuelve a abrir la app
- **THEN** sigue sin conectar hasta otro Allow
