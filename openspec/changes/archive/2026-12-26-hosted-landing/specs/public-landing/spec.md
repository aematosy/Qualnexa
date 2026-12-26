## ADDED Requirements

### Requirement: Contenido de la landing en modo nube

En modo nube, la landing SHALL explicar que los resultados llegan desde el CI, qué formatos se leen y que el acceso es por invitación. MUST NOT decir que Qualnexa ejecuta los tests ni ofrecer opciones que esa instalación no tiene.

#### Scenario: Sin promesas de ejecución

- **WHEN** alguien sin sesión lee la landing de una instancia en modo nube
- **THEN** ve cómo conectar un pipeline
- **AND** ningún texto ofrece ejecutar tests desde Qualnexa

## MODIFIED Requirements

### Requirement: Landing pública sin sesión

Al abrir Qualnexa sin sesión en la ruta raíz (`#/` o sin hash), el frontend SHALL mostrar una landing pública. Con sesión válida, la ruta raíz SHALL abrir la aplicación como hasta ahora. La landing MUST NOT pedir ni mostrar datos de proyectos, ejecuciones, métricas, usuarios ni configuración del workspace: solo contenido estático del producto y la política de registro de `GET /api/auth/providers`.

#### Scenario: Visita nueva

- **WHEN** alguien sin sesión abre la URL de Qualnexa
- **THEN** ve la landing con hero, frameworks soportados, qué permite ejecutar, entender y administrar, y CTA final
- **AND** no se hace ninguna petición a rutas protegidas de la API

#### Scenario: Usuario con sesión

- **WHEN** un usuario con sesión válida abre la URL de Qualnexa
- **THEN** se abre la aplicación y no se muestra la landing

#### Scenario: Instancia de un equipo

- **WHEN** alguien sin sesión abre una instancia en modo nube
- **THEN** ve la landing, con la entrada al formulario de acceso

### Requirement: Rutas de acceso directas

`#/login` SHALL abrir el formulario de inicio de sesión y `#/signup` SHALL abrirlo en modo alta, sin pasar por la landing. El formulario de acceso SHALL ofrecer un enlace de vuelta a la landing. Los enlaces de correo (`#/auth/verify`, `#/auth/invite`, `#/auth/reset`) y el buzón de desarrollo SHALL seguir funcionando como hasta ahora.

#### Scenario: Enlace directo al alta

- **WHEN** alguien sin sesión abre `#/signup`
- **THEN** ve el formulario en modo crear cuenta

#### Scenario: Volver a la landing

- **WHEN** en el formulario de acceso se pulsa el enlace a la página principal
- **THEN** se muestra la landing

#### Scenario: Enlace a una pantalla sin sesión

- **WHEN** alguien sin sesión abre un enlace a una pantalla, como `#/reports/<id>`
- **THEN** ve el formulario de acceso
- **AND** al iniciar sesión se abre esa pantalla
