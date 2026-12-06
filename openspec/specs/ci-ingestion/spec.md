# ci-ingestion Specification

## Purpose

Recibir en Qualnexa los resultados de pruebas ejecutadas en pipelines externos (GitHub Actions, GitLab CI, Jenkins u otros) para que compartan histórico, métricas, reportes y análisis con las ejecuciones lanzadas desde Qualnexa.

## Requirements

### Requirement: Tokens de ingesta por proyecto

El sistema SHALL permitir crear, listar y revocar tokens de ingesta asociados a un proyecto. El valor del token MUST mostrarse solo al crearlo y guardarse únicamente como hash; un token revocado o de otro proyecto MUST ser rechazado.

#### Scenario: Crear un token

- **WHEN** se crea un token llamado `github-main` para `playwright-demo`
- **THEN** la respuesta incluye el valor `qnx_…` una única vez y el listado posterior solo muestra su nombre, su prefijo y sus fechas

#### Scenario: Token revocado

- **WHEN** un pipeline publica con un token revocado
- **THEN** la respuesta es 401 y no se crea ninguna ejecución

### Requirement: Publicación de resultados

El sistema SHALL aceptar en `POST /api/ingest/v1/executions`, autenticado con un token de ingesta, uno o varios reportes JUnit XML o resultados Allure (`*-result.json`) y sus metadatos (rama, commit, entorno, proveedor de CI, URL del pipeline, número de build, fechas, framework, `externalId`), y SHALL crear una Execution con `trigger` `CI` cuyo resultado normalizado salga de esos reportes.

#### Scenario: JUnit de un pipeline con fallos

- **WHEN** GitHub Actions publica el JUnit de Playwright con 5 tests y 1 fallo, rama `main` y entorno `staging`
- **THEN** se crea una Execution `FAILED` con 5 tests, 4 pasados y 1 fallido, `trigger` `CI`, rama `main` y entorno `staging`, y la respuesta devuelve su id y su URL

#### Scenario: Resultados Allure

- **WHEN** se publican archivos `*-result.json` de Allure con 3 tests pasados y 1 roto
- **THEN** la Execution tiene 4 tests, 3 pasados y 1 fallido

#### Scenario: Reportes sin tests

- **WHEN** los archivos publicados no contienen ningún test legible
- **THEN** la Execution termina en `ERROR` explicando que no se encontraron resultados

### Requirement: Idempotencia de la publicación

Una publicación con un `externalId` ya recibido para el mismo proyecto SHALL devolver la Execution existente sin crear otra.

#### Scenario: Reintento del paso de publicación

- **WHEN** el mismo run de CI publica dos veces con `externalId` `gh-123-1`
- **THEN** solo existe una Execution y la segunda respuesta devuelve su id

### Requirement: Límites y validación de la ingesta

El sistema SHALL rechazar las publicaciones que superen 50 MB o 200 archivos, las que no traigan ningún archivo de resultados y los metadatos con formato inválido, sin crear ninguna Execution, y MUST NOT registrar en logs el valor del token.

#### Scenario: Sin archivos de resultados

- **WHEN** se publica solo con metadatos
- **THEN** la respuesta es 400 y no se crea ninguna Execution

### Requirement: Triage automático opcional

Cuando la publicación pide `analyze=true`, la Execution resultante es `FAILED` o `ERROR` y hay un proveedor de IA configurado, el sistema SHALL lanzar su triage de IA en segundo plano; sin proveedor, la publicación MUST completarse igualmente indicando que no se analizó.

#### Scenario: Publicación fallida con análisis

- **WHEN** se publica un run con fallos y `analyze=true` con la IA configurada
- **THEN** la respuesta incluye el id del análisis en curso
