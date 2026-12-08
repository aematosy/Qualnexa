# Spec Delta

## MODIFIED Requirements

### Requirement: Resultados normalizados

El sistema SHALL convertir los reportes JUnit XML del framework a un resultado normalizado (`total`, `passed`, `failed`, `skipped`, `flaky`, `durationMs`, `source`), buscándolos en el proyecto, en su directorio de build si lo declara fuera y en el directorio de reportes de la ejecución. Solo MUST considerar reportes generados por la ejecución actual.

#### Scenario: Reportes antiguos en disco

- **WHEN** existen reportes JUnit XML de una ejecución anterior y la actual no genera ninguno
- **THEN** la Execution no tiene resultado normalizado

#### Scenario: Directorio de build fuera del proyecto

- **WHEN** el `pom.xml` declara `<build><directory>` fuera del proyecto (por ejemplo `${user.home}/.cache/maven-builds/${project.artifactId}`) y la ejecución genera allí sus reportes JUnit
- **THEN** la Execution tiene resultado normalizado a partir de esos reportes

#### Scenario: Reporte en el directorio de la ejecución

- **WHEN** el framework escribe su JUnit XML en el directorio de reportes que Qualnexa le indicó para esa ejecución
- **THEN** la Execution tiene resultado normalizado a partir de ese reporte
