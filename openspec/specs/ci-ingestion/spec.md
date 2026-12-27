# ci-ingestion Specification

## Purpose

Recibir en Qualnexa los resultados de pruebas ejecutadas en pipelines externos (GitHub Actions, GitLab CI, Jenkins u otros) para que compartan histórico, métricas, reportes y análisis con las ejecuciones lanzadas desde Qualnexa.

## Requirements

### Requirement: Tokens de ingesta por proyecto

El sistema SHALL permitir crear, listar y revocar tokens de ingesta asociados a un proyecto; crear y revocar MUST estar reservado a usuarios `ADMIN`. El valor del token MUST mostrarse solo al crearlo y guardarse únicamente como hash; un token revocado o de otro proyecto MUST ser rechazado.

#### Scenario: Crear un token

- **WHEN** un `ADMIN` crea un token llamado `github-main` para `playwright-demo`
- **THEN** la respuesta incluye el valor `qnx_…` una única vez y el listado posterior solo muestra su nombre, su prefijo y sus fechas

#### Scenario: Token revocado

- **WHEN** un pipeline publica con un token revocado
- **THEN** la respuesta es 401 y no se crea ninguna ejecución

#### Scenario: Member sin permiso

- **WHEN** un `MEMBER` intenta crear o revocar un token
- **THEN** la respuesta es 403 y el token no cambia

### Requirement: Estado de la conexión de cada pipeline

El sistema SHALL ofrecer en `GET /api/integrations` los proyectos de CI o con tokens activos, con cuántos tokens activos tienen, si alguno ya se usó y su última publicación. La pantalla de integraciones MUST separar los pipelines de los proyectos que se ejecutan en una computadora, que no necesitan token, y MUST mostrar un pipeline como conectado solo si un token activo ya se usó y hay un resultado recibido.

#### Scenario: Llega el primer resultado

- **WHEN** un pipeline publica por primera vez mientras alguien mira su conexión
- **THEN** la pantalla pasa sola de esperar el primer resultado a recibir resultados y muestra esa ejecución

#### Scenario: Proyecto de una computadora

- **WHEN** alguien elige en integraciones un proyecto que se ejecuta en su computadora y no tiene tokens
- **THEN** la pantalla indica que no hay nada que conectar y ofrece abrir el proyecto

#### Scenario: Token nuevo tras revocar el anterior

- **WHEN** se revocan los tokens de un proyecto con resultados y se crea otro que aún no se usó
- **THEN** la conexión vuelve a esperar un resultado aunque se conserven los anteriores

### Requirement: Publicación de resultados

El sistema SHALL aceptar en `POST /api/ingest/v1/executions`, autenticado con un token de ingesta, uno o varios reportes JUnit XML, resultados Allure (`*-result.json`), reportes Cucumber JSON o reportes del reporter JSON de Playwright, y sus metadatos (rama, commit, entorno, proveedor de CI, URL del pipeline, número de build, fechas, framework, `externalId`), y SHALL crear una Execution con `trigger` `CI` cuyo resultado normalizado salga de esos reportes.

#### Scenario: JUnit de un pipeline con fallos

- **WHEN** GitHub Actions publica el JUnit de Playwright con 5 tests y 1 fallo, rama `main` y entorno `staging`
- **THEN** se crea una Execution `FAILED` con 5 tests, 4 pasados y 1 fallido, `trigger` `CI`, rama `main` y entorno `staging`, y la respuesta devuelve su id y su URL

#### Scenario: Resultados Allure

- **WHEN** se publican archivos `*-result.json` de Allure con 3 tests pasados y 1 roto
- **THEN** la Execution tiene 4 tests, 3 pasados y 1 fallido

#### Scenario: Cucumber JSON

- **WHEN** se publica un `cucumber.json` con 2 features y 4 scenarios, uno con un step fallido y otro con un step sin definir
- **THEN** la Execution tiene 4 tests, 2 pasados y 2 fallidos, cada test con el nombre del scenario, su feature y su línea, y el fallido muestra el mensaje del step

#### Scenario: Playwright JSON

- **WHEN** se publica el reporte del reporter JSON de Playwright con 6 tests: 4 esperados, 1 inesperado y 1 flaky
- **THEN** la Execution tiene 6 tests, 1 fallido y 1 flaky, y los tests quedan enlazados con el catálogo por archivo y línea cuando el proyecto lo tiene

#### Scenario: Reportes ilegibles

- **WHEN** no se puede leer ningún reporte en los archivos publicados
- **THEN** la Execution termina en `ERROR` explicando que no se encontraron resultados

#### Scenario: Reportes sin tests

- **WHEN** los archivos publicados son reportes válidos que no listan ningún test
- **THEN** la Execution termina en `NO_RESULTS` explicando que los reportes no contienen tests

#### Scenario: Todos los tests omitidos

- **WHEN** todos los tests de los reportes publicados están omitidos
- **THEN** la Execution termina en `NO_RESULTS`

#### Scenario: Un XML dañado entre los publicados

- **WHEN** se publica un JUnit en verde y otro cortado
- **THEN** la Execution termina en `ERROR` y nombra el archivo dañado en su mensaje y en su log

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

### Requirement: Reconocimiento de reportes JSON

Los archivos JSON publicados SHALL reconocerse por su contenido (Allure, Cucumber o Playwright); un archivo JSON que no sea de ningún formato reconocido SHALL ignorarse y anotarse en el log de la ejecución.

#### Scenario: JSON desconocido

- **WHEN** junto a un JUnit válido se publica un `package.json`
- **THEN** la Execution usa el JUnit y su log indica que `package.json` se ignoró por no tener un formato reconocido

### Requirement: Publicaciones con límite y reintento

En modo nube, el sistema SHALL limitar las publicaciones de cada proyecto por minuto y responder 429 con `Retry-After` al superarlo. El script de publicación SHALL reintentar cuando el servidor no responde, está despertando o pide esperar, sin crear ejecuciones duplicadas.

#### Scenario: Servidor dormido

- **WHEN** el CI publica mientras el servidor despierta
- **THEN** el script reintenta y la ejecución aparece una sola vez

### Requirement: Reporte HTML con la publicación

El script de publicación SHALL enviar con los resultados el reporte HTML del framework: la ruta de `QUALNEXA_ARTIFACT` o, sin ella, la primera carpeta habitual que exista; con `none` no envía ninguno. Un reporte ausente, demasiado grande o que no se pueda comprimir MUST NOT impedir publicar los resultados.

#### Scenario: Pipeline sin configurar

- **WHEN** un pipeline de Karate que solo indica sus XML termina con `target/karate-reports` generado
- **THEN** la ejecución queda con el reporte y se puede abrir

#### Scenario: Reporte demasiado grande

- **WHEN** el reporte no cabe en el límite de la publicación
- **THEN** se publican los resultados y el script dice por qué no envió el reporte

### Requirement: Detalle de los tests de Karate

Cuando se publica el reporte de Karate, cada test SHALL tomar de él su duración, etiquetas y pasos. Solo los pasos fallidos SHALL guardar su log, recortado.

#### Scenario: Tiempos reales

- **WHEN** el JUnit de Karate dice 0 s y su reporte 697 ms para un scenario
- **THEN** el test muestra 697 ms y sus pasos
