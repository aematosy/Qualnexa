# public-landing Specification

## Purpose

Presentar Qualnexa a quien la abre sin sesión: qué es, qué frameworks y capacidades ofrece y cómo empezar, sin mostrar datos del workspace, y llevarle al acceso o al alta según la política de registro.

## Requirements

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

### Requirement: Contenido honesto del producto

La landing SHALL describir solo capacidades que existen en Qualnexa, entre ellas: ejecución multi-framework y comandos personalizados, logs en vivo, resultados normalizados, analytics y comparación, histórico por test y tests inestables, IA con proveedor configurable, notificaciones, ingesta desde CI y cuentas de equipo. MUST NOT mostrar métricas, contadores, ejecuciones, testimonios ni capturas con datos inventados; las ilustraciones SHALL ser esquemáticas.

#### Scenario: Sin cifras inventadas

- **WHEN** se revisa el contenido de la landing
- **THEN** no aparece ninguna cifra de uso, pass rate, número de ejecuciones o cliente que no proceda de la aplicación

### Requirement: Llamadas a la acción según la política de registro

Los CTAs de la landing SHALL adaptarse a `GET /api/auth/providers`:
- si es el primer acceso (`firstAccount`), el CTA principal SHALL llevar al alta del administrador;
- si el registro está abierto (`openSignup`), SHALL ofrecer crear cuenta e iniciar sesión;
- en otro caso, SHALL ofrecer solo iniciar sesión e indicar que el acceso es por invitación.

Si esa petición falla, la landing SHALL seguir mostrándose con el CTA de iniciar sesión.

#### Scenario: Workspace nuevo

- **WHEN** no existe ninguna cuenta y se abre la landing
- **THEN** el CTA principal es "Set up your workspace" y lleva a `#/signup`

#### Scenario: Solo por invitación

- **WHEN** el registro no está abierto y ya existen cuentas
- **THEN** la landing ofrece "Sign in" y muestra que el acceso es por invitación, sin botón de crear cuenta

#### Scenario: Política no disponible

- **WHEN** `GET /api/auth/providers` falla
- **THEN** la landing se muestra igualmente con el CTA "Sign in"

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

### Requirement: Presentación de la landing

La landing SHALL funcionar en modo claro y oscuro, con un conmutador de tema que use la misma preferencia guardada que la aplicación. Sus textos e ilustraciones SHALL crecer con la pantalla, de 320 a 2560 px de ancho, sin desbordamiento horizontal. `index.html` SHALL incluir descripción y metadatos `og:*` de la plataforma.

#### Scenario: Cambio de tema

- **WHEN** en la landing se cambia a modo oscuro
- **THEN** la landing se muestra en oscuro y la aplicación conserva esa preferencia al iniciar sesión

#### Scenario: Móvil

- **WHEN** la landing se abre con un ancho de 375 px
- **THEN** todo el contenido es legible y no hay scroll horizontal

#### Scenario: Pantalla grande

- **WHEN** la landing se abre con un ancho de 2560 px
- **THEN** los textos y las ilustraciones se muestran más grandes que en un portátil

### Requirement: Contenido de la landing en modo nube

En modo nube, la landing SHALL explicar que los resultados llegan desde el CI, qué formatos se leen y que el acceso es por invitación. MUST NOT decir que Qualnexa ejecuta los tests ni ofrecer opciones que esa instalación no tiene.

#### Scenario: Sin promesas de ejecución

- **WHEN** alguien sin sesión lee la landing de una instancia en modo nube
- **THEN** ve cómo conectar un pipeline
- **AND** ningún texto ofrece ejecutar tests desde Qualnexa

### Requirement: Movimiento de la landing

La landing SHALL mostrar con ilustraciones animadas cómo llegan los resultados y qué se obtiene de ellos. Las animaciones que se repiten SHALL detenerse fuera de pantalla. Si la persona pide reducir el movimiento, MUST NOT haber animaciones y las ilustraciones SHALL verse terminadas.

#### Scenario: Movimiento reducido

- **WHEN** el sistema de quien visita pide reducir el movimiento
- **THEN** la landing se ve completa y quieta
