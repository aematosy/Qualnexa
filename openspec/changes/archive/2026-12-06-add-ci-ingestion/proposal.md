# Proposal

## Why

Hoy Qualnexa solo conoce las ejecuciones que lanza él mismo. La mayoría de las pruebas de un equipo corren en sus pipelines (GitHub Actions, GitLab CI, Jenkins), y esos resultados no llegan al histórico, al dashboard, a Reports ni a los agentes de IA. La fase 2 abre esa puerta: cualquier pipeline publica sus resultados con una sola llamada HTTP y un token, y esos resultados quedan junto a los demás con su rama, su commit y su entorno. Es la base de la fase 3, la comparación de entornos y ramas.

## What Changes

- **Tokens de ingesta por proyecto**: se crean, se listan y se revocan desde la UI. Se muestran una única vez y se guardan solo como hash. Solo sirven para publicar resultados de su proyecto.
- **Endpoint de ingesta** `POST /api/ingest/v1/executions` (multipart) con cabecera `Authorization: Bearer qnx_…`:
  - **Archivos de resultados:**
    - JUnit XML, que cubre Maven Surefire/Failsafe, Gradle, Karate, Cucumber, Pytest, Playwright, Jest, TestNG…;
    - resultados Allure (`*-result.json`);
    - opcionalmente, un ZIP del reporte como artifact.
  - **Metadatos:** `branch`, `commit`, `commitMessage`, `environment`, `ciProvider` (`github`, `gitlab`, `jenkins`, `azure`, `other`), `pipelineUrl`, `buildNumber`, `startedAt`, `finishedAt`, `framework` y `externalId`.
  - **Idempotencia** por `externalId`: reenviar el mismo run de CI no duplica la ejecución.
  - **Respuesta** inmediata con el id de la ejecución, su estado, el resumen de tests y su URL en Qualnexa.
- **Ejecución ingerida**: es una Execution normal con `trigger: CI` y un bloque `ci` (proveedor, rama, commit, entorno, pipeline, build). Su estado sale de los resultados:
  - `FAILED` si hay fallos;
  - `PASSED` si todos pasan;
  - `ERROR` si los reportes no contienen tests o son ilegibles.

  Sus resultados se enlazan con el catálogo del proyecto cuando existe. Aparece en History, Dashboard, Reports, el detalle del reporte y AI Insights sin cambios en esas pantallas, salvo mostrar rama, commit y enlace al pipeline.
- **Triage automático opcional** (`analyze=true`): si la ejecución falla y hay un proveedor de IA configurado, lanza el triage de la fase 1.
- **Proyectos solo-CI**: proyectos registrados sin código local (`sourceType: CI`) cuyos resultados llegan únicamente por ingesta. No tienen catálogo ni se pueden ejecutar desde Qualnexa.
- **Sección "Integrations"**:
  - tokens por proyecto;
  - fragmentos listos para copiar para GitHub Actions, GitLab CI, Jenkins y curl;
  - las últimas publicaciones recibidas.
- **Script `ci/qualnexa-publish.sh`** (bash + curl) que empaqueta los resultados y rellena los metadatos desde las variables estándar de cada CI.

## Capabilities

### New Capabilities

- `ci-ingestion`: publicación de resultados desde pipelines externos (tokens, endpoint, formatos, metadatos, idempotencia).

### Modified Capabilities

- `project-registry`: nuevo requisito "Proyectos solo-CI".
- `execution-history`: nuevo requisito "Origen CI de una ejecución" (rama, commit, entorno y enlace al pipeline visibles y filtrables).

## Impact

- Backend:
  - Migración 4 (`ingest_tokens` y columnas `branch`, `commit_sha` y `external_id` en `executions`).
  - `core/ingestion/*`: tokens, servicio y parser de Allure.
  - `api/ingest-routes.ts` y `api/ingest-token-routes.ts`.
  - Resolutor de origen `CI`.
  - Modelo `ExecutionJob.ci`.
  - Reutiliza el parser JUnit, los linkers, el almacén de ejecuciones y `AiService`.
- Frontend:
  - Sección Integrations.
  - Opción "CI only" al añadir un proyecto.
  - Rama, commit y pipeline en History, el detalle del reporte y Executions.
  - Filtros por rama y entorno en History.
- Repositorio: `ci/qualnexa-publish.sh` y ejemplos de pipeline en `ci/examples/`.
- Fuera de alcance:
  - autenticación de usuarios de la UI (el resto de la API sigue sin login, como hoy);
  - comparación entre entornos y ramas (fase 3);
  - notificaciones (fase 4).
