## MODIFIED Requirements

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
