## MODIFIED Requirements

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

## ADDED Requirements

### Requirement: Movimiento de la landing

La landing SHALL mostrar con ilustraciones animadas cómo llegan los resultados y qué se obtiene de ellos. Las animaciones que se repiten SHALL detenerse fuera de pantalla. Si la persona pide reducir el movimiento, MUST NOT haber animaciones y las ilustraciones SHALL verse terminadas.

#### Scenario: Movimiento reducido

- **WHEN** el sistema de quien visita pide reducir el movimiento
- **THEN** la landing se ve completa y quieta
