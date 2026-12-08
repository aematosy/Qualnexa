# Spec Delta

## MODIFIED Requirements

### Requirement: Artifacts de la ejecución

El sistema SHALL recolectar al terminar los artifacts conocidos del framework del proyecto (reportes HTML, capturas, videos, etc.), copiarlos a un directorio propio de la Execution y permitir descargarlos (`GET /api/executions/jobs/:id/artifacts/:index/download`).

#### Scenario: Descargar un artifact

- **WHEN** el usuario descarga un artifact listado en una Execution terminada
- **THEN** el sistema devuelve el archivo como adjunto, o `404` si ya no existe en disco

#### Scenario: Nombre del reporte comprimido

- **WHEN** una ejecución de `Karate_v2_demo` iniciada el 6/12/2026 a las 14:47 genera varios archivos HTML de reporte
- **THEN** se agrupan en `karate-v2-demo_061226_1447.zip`, que se descarga con ese nombre
