## MODIFIED Requirements

### Requirement: API protegida por sesión

Toda ruta `/api/*` SHALL exigir una sesión válida de un usuario activo y verificado, y MUST responder 401 sin ejecutar la acción en caso contrario, salvo las rutas públicas definidas en "Rutas públicas de la API".

#### Scenario: Petición sin sesión

- **WHEN** se llama a `GET /api/projects` sin cookie de sesión
- **THEN** la respuesta es 401 y no se devuelve ningún proyecto

#### Scenario: Ingesta con token sin sesión

- **WHEN** un pipeline publica en `POST /api/ingest/v1/executions` con un token de ingesta válido y sin cookie
- **THEN** la publicación se acepta como antes

#### Scenario: Interfaz sin sesión

- **WHEN** se abre Qualnexa sin sesión en la ruta raíz
- **THEN** se muestra la landing pública y no se muestran datos de proyectos ni ejecuciones

#### Scenario: Sesión caducada en la interfaz

- **WHEN** una sesión caduca mientras se usa, o se abre `#/login` sin sesión
- **THEN** se muestra la pantalla de inicio de sesión y no se muestran datos de proyectos ni ejecuciones
