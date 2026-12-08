# Spec Delta

## ADDED Requirements

### Requirement: Origen CI de una ejecución

Las ejecuciones publicadas desde CI SHALL mostrar en History, en Executions y en el detalle del reporte su proveedor de CI, rama, commit (abreviado) y entorno, con enlace al pipeline cuando se publicó, y el histórico SHALL poder filtrarse por rama y por entorno.

#### Scenario: Filtrar por rama

- **WHEN** en History se filtra por la rama `main`
- **THEN** solo se listan ejecuciones publicadas con esa rama

#### Scenario: Enlace al pipeline

- **WHEN** se abre el reporte de una ejecución publicada con `pipelineUrl`
- **THEN** el detalle muestra la rama, el commit y un enlace a ese pipeline
