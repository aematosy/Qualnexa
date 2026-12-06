# Design

## Context

Ver proposal.md. Piezas que ya existen y se reutilizan:
- `parseJunitXmlResults(roots, baseline, explicitDirectories)`;
- los linkers de resultados con el catálogo (`linkTestResults`);
- `saveExecutionJob`, con todo lo que se deriva de él (History, Dashboard, Reports, IA);
- `AiService.startExecutionTriage`;
- el plugin `@fastify/multipart`, ya registrado.

Lo que falta:
- autenticación por token;
- un parser de Allure;
- metadatos de CI en el modelo;
- columnas indexables para filtrar por rama y entorno;
- proyectos sin código local.

## Goals / Non-Goals

**Goals:**
- Publicar desde cualquier CI con `curl`, sin SDK obligatorio.
- Que una ejecución ingerida sea indistinguible de una local en todas las pantallas y análisis, salvo por su origen.

**Non-Goals:**
- Login de usuarios y permisos de la UI.
- Webhooks de entrada de GitHub o GitLab.
- Subir logs completos del pipeline: solo los reportes y un artifact opcional.
- Comparación de entornos y ramas (fase 3).

## Decisions

1. **Token por proyecto con formato `qnx_<prefijo8>_<secreto32>`** (base62, 190+ bits).
   - Se guarda el hash SHA-256 del token completo, el prefijo (para mostrarlo y buscarlo) y las fechas de creación, último uso y revocación.
   - Se busca por prefijo y se compara con `timingSafeEqual`.
   - El valor del token nunca se registra en logs; Fastify redacta la cabecera `authorization`.
   - Alternativa descartada: un token global, porque no limita el daño si se filtra.
2. **Multipart con campos de metadatos y archivos**:
   - los `*.xml` se tratan como JUnit, los `*-result.json` como Allure y los `.zip` como artifact;
   - los archivos se guardan en `<dataDir>/reports/<executionId>/ingest/` y se parsean desde ahí con el parser JUnit existente;
   - el parser de Allure es nuevo, en `results/allure-results-parser.ts`, y produce el mismo `ExecutionResult`: `passed`; `failed` y `broken` cuentan como fallidos; `skipped` como omitido; y los reintentos con éxito como `FLAKY`.

   El procesamiento es síncrono y acotado (50 MB, 200 archivos): parsear unos XML tarda milisegundos y la respuesta inmediata con el resumen le sirve al pipeline. El triage de IA sí va en segundo plano.
3. **Estado de una ejecución ingerida**: lo resuelve la misma `resolveProcessOutcome` con exit code 0 (resultados con fallos → `FAILED`; reporte vacío → `ERROR`), de modo que las reglas de estado coinciden con las ejecuciones locales.
4. **Modelo**:
   - `ExecutionJob.ci = { provider, branch, commit, commitMessage, environment, pipelineUrl, buildNumber, externalId }`;
   - `environment` sigue en `ExecutionJob.environment`;
   - la migración 4 añade `branch`, `commit_sha`, `environment` y `external_id` (con índice único `(project_id, external_id)` donde no sea nulo) a `executions`, para filtrar y para la idempotencia;
   - las fechas `startedAt` y `finishedAt` las envía el CI, o se toma la fecha de recepción si faltan.
5. **Proyectos solo-CI**:
   - un resolutor de origen `CI` crea un manifiesto sin runtimes, build tools ni catálogo, con `location` `ci://<slug>` para mantener la identidad única por ubicación;
   - el planificador bloquea su ejecución con un check propio;
   - si un proyecto local publica desde CI, sus resultados se enlazan con su catálogo igual que en una ejecución local.
6. **Script `ci/qualnexa-publish.sh`**:
   - detecta GitHub (`GITHUB_*`), GitLab (`CI_*`) y Jenkins (`GIT_BRANCH`, `BUILD_URL`…);
   - recoge los reportes por glob;
   - usa `curl --form-string` para los metadatos y `-F file=@…` para los archivos;
   - devuelve un código distinto de 0 solo si la publicación falla, nunca por los tests fallidos (eso lo decide el pipeline).

## Risks / Trade-offs

- [La API de la UI no tiene login: cualquiera con acceso a la red puede crear tokens] → se documenta y se recomienda no exponer Qualnexa fuera de una red de confianza hasta que haya autenticación de usuarios (fase 5). El endpoint de ingesta sí exige token desde el principio.
- [Reportes enormes] → límites de tamaño y de número de archivos, y escritura en disco por streaming.
- [JUnit de frameworks con particularidades (nombres, suites anidadas)] → se reutiliza el parser endurecido en las fases anteriores; Allure aporta un formato alternativo.

## Migration Plan

La migración 4 es aditiva: columnas nulas e índice nuevo. Las ejecuciones existentes no cambian. Rollback: revertir el commit; las columnas nuevas no afectan a versiones anteriores.
