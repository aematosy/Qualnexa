# Spec Delta

## ADDED Requirements

### Requirement: Detalle de una ejecución por enlace directo

Abrir la URL del reporte de una ejecución (`#/reports/<id>`) SHALL mostrar su detalle aunque no esté entre las ejecuciones cargadas por la interfaz, pidiéndola al backend; solo SHALL mostrarse "no encontrada" cuando el backend confirma que no existe.

#### Scenario: Enlace a una ejecución antigua o recién publicada

- **WHEN** se abre `#/reports/<id>` de una ejecución publicada desde CI después de cargar la página
- **THEN** se muestra su detalle sin recargar

#### Scenario: Ejecución inexistente

- **WHEN** se abre `#/reports/<id>` con un id que no existe
- **THEN** se muestra que la ejecución no existe
