# app-shell Specification

## ADDED Requirements

### Requirement: Dirección por pantalla

Cada sección, proyecto, ejecución y pestaña de Settings SHALL tener una dirección propia, de modo que recargar, compartir el enlace y los botones atrás y adelante conserven la pantalla. Una dirección con un proyecto o una ejecución inexistentes SHALL explicarlo y ofrecer una salida. Al cambiar de pantalla, los diálogos y paneles abiertos SHALL cerrarse.

#### Scenario: Recargar un proyecto

- **WHEN** se recarga la página con un proyecto abierto
- **THEN** se vuelve a mostrar ese proyecto

#### Scenario: Ejecución inexistente

- **WHEN** se abre `#/reports/<id>` con un id que no existe
- **THEN** se indica que la ejecución no se encuentra y se puede volver

#### Scenario: Atrás con un panel abierto

- **WHEN** se pulsa atrás con el historial de un test abierto
- **THEN** el panel se cierra al mostrar la pantalla anterior

### Requirement: Carga por pantalla

El frontend SHALL descargar el código de cada pantalla cuando se necesita y MUST NOT descargar la aplicación para mostrar la landing o el acceso. Las comprobaciones lentas del servidor (herramientas instaladas y resumen de configuración) SHALL pedirse solo en las pantallas que las muestran.

#### Scenario: Visitante sin sesión

- **WHEN** se abre la landing
- **THEN** no se descarga el código de la aplicación

### Requirement: Movimiento discreto

Las animaciones SHALL ser breves, no retrasar la interacción y MUST NOT mostrar cifras intermedias que no sean reales. Con la preferencia de reducir movimiento del sistema, la interfaz SHALL mostrarse sin animaciones.

#### Scenario: Reducir movimiento

- **WHEN** el sistema tiene activada la reducción de movimiento
- **THEN** el contenido aparece directamente en su estado final

### Requirement: Lanzamiento seguro desde la interfaz

Si la configuración de una ejecución no se puede guardar o es incompleta, la interfaz SHALL mostrar el error y MUST NOT continuar con otro comando. Un plan preparado SHALL lanzarse como máximo una vez desde la interfaz, aunque se pulse varias veces.

#### Scenario: Comando sin programa

- **WHEN** se activa el comando propio y se deja vacío el programa
- **THEN** no se prepara la ejecución y se indica qué falta

#### Scenario: Doble clic en Execute

- **WHEN** se pulsa Execute dos veces seguidas
- **THEN** se crea una sola ejecución

### Requirement: Fallo contenido de una pantalla

Si una pantalla falla al mostrarse, la interfaz SHALL mantener el menú, indicar el fallo y permitir ir a otra sección o recargar.

#### Scenario: Error en una pantalla

- **WHEN** el componente de una pantalla lanza un error
- **THEN** se muestra un aviso en su lugar y el menú sigue funcionando
