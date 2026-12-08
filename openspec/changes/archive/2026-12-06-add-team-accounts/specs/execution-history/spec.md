# Spec Delta

## MODIFIED Requirements

### Requirement: Origen CI de una ejecución

Las ejecuciones publicadas desde CI SHALL mostrar en History, en Executions y en el detalle del reporte su proveedor de CI, rama, commit (abreviado) y entorno, con enlace al pipeline cuando se publicó, y el histórico SHALL poder filtrarse por rama y por entorno. Cuando la ejecución tiene URL de pipeline, el detalle SHALL ofrecer la acción "Re-run in CI", que abre ese pipeline en una pestaña nueva; Qualnexa MUST NOT intentar relanzar el pipeline por sí mismo.

#### Scenario: Filtrar por rama

- **WHEN** en History se filtra por la rama `main`
- **THEN** solo se listan ejecuciones publicadas con esa rama

#### Scenario: Enlace al pipeline

- **WHEN** se abre el reporte de una ejecución publicada con `pipelineUrl`
- **THEN** el detalle muestra la rama, el commit y un enlace a ese pipeline

#### Scenario: Re-run in CI

- **WHEN** en el detalle de una ejecución publicada con `pipelineUrl` se pulsa "Re-run in CI"
- **THEN** se abre el pipeline en una pestaña nueva

#### Scenario: Sin URL de pipeline

- **WHEN** la ejecución publicada no trae `pipelineUrl`
- **THEN** no se muestra "Re-run in CI"
