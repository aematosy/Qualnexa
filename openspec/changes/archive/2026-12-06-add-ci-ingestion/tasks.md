# Tasks

## 1. Base de datos y modelo

- [x] 1.1 Migración 4: tabla `ingest_tokens`; columnas `branch`, `commit_sha`, `environment` y `external_id` en `executions`, con índice único `(project_id, external_id)`. `ExecutionJob.ci` y su persistencia. Verificar con los tests de base de datos (esquema 4 y datos antiguos intactos).
- [x] 1.2 Tokens: crear (valor una sola vez), listar sin secreto, revocar y verificar por prefijo con comparación en tiempo constante (tests).

## 2. Ingesta

- [x] 2.1 Parser Allure `*-result.json` → `ExecutionResult` (passed, failed y broken, skipped, reintentos como flaky) (tests con fixtures).
- [x] 2.2 Servicio de ingesta: guardar los archivos en el directorio de la ejecución, parsear JUnit y Allure, enlazar con el catálogo, resolver el estado, idempotencia por `externalId` y triage opcional (tests con base de datos temporal).
- [x] 2.3 `POST /api/ingest/v1/executions` (multipart, Bearer, límites, validación de metadatos, cabecera de autorización redactada en logs) y rutas de gestión de tokens (tests de ruta: 401, 400, 201 y reintento).

## 3. Proyectos solo-CI

- [x] 3.1 Origen `CI` (resolutor, registro por nombre) y bloqueo de ejecución en el plan (tests).

## 4. Frontend

- [x] 4.1 Sección Integrations: proyectos, tokens (crear con copia única y revocar), fragmentos para GitHub Actions, GitLab CI, Jenkins y curl, y últimas publicaciones.
- [x] 4.2 "CI only" al añadir un proyecto; badges de rama, commit, entorno y pipeline en History, Executions y el detalle del reporte; filtros por rama y entorno en History.

## 5. Script y validación

- [x] 5.1 `ci/qualnexa-publish.sh` y `ci/examples/` (GitHub Actions, GitLab CI, Jenkinsfile).
- [x] 5.2 Typecheck, tests, build y `openspec validate --all --strict`.
- [x] 5.3 E2E real: publicar con el script el JUnit real de `playwright-demo` y de Karate, y un Allure de ejemplo, simulando las variables de GitHub, GitLab y Jenkins. Comprobar estados, rama, commit, idempotencia, token revocado, proyecto solo-CI, que aparecen en History, Dashboard, Reports y el detalle, y el triage automático con Ollama. Ampliar `e2e/full_e2e.py` con una sección `ingest`.
- [x] 5.4 CONTEXTO.md (fase 2 hecha, uso de la ingesta y aviso de seguridad).

## Workflow follow-up

- Archivar el change (nueva spec `ci-ingestion`), bitácora 1.4.0 y commit.
