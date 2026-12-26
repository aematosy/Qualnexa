## Why

El usuario publicó sus pruebas de Karate y no encontró el reporte HTML: el paso del pipeline solo enviaba el XML y Qualnexa solo sabía descargar reportes, no abrirlos. Además los tests aparecían con 0 ms, porque Karate escribe tiempo 0 en su JUnit.

## What Changes

- El script de publicación busca y envía el reporte HTML del framework sin configurar nada.
- Los reportes se abren dentro de Qualnexa en otra pestaña, aislados de la sesión.
- Los tests de Karate toman del reporte su tiempo, etiquetas y pasos.
- Un test conserva su histórico aunque cambie de línea; los ejemplos de un outline se distinguen.
- Fallos encontrados en el repaso de pantallas: revocar tokens, proyectos de CI con "0 tests", textos que no aplican.

## Capabilities

### Modified Capabilities

- `artifact-storage`: abrir reportes.
- `ci-ingestion`: envío del reporte y detalle de Karate.
- `test-history`: identidad independiente de la línea.
- `quality-analytics`: número de tests de proyectos sin código.

## Impact

`ci/qualnexa-publish.sh`, `backend/src/api/report-routes.ts`, `core/reports/`, `results/karate-report.ts`, `results/report-archive.ts` y las pantallas de detalle, proyecto, integraciones y dashboard.
