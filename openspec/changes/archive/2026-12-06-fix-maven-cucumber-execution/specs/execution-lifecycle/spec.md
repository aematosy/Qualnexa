# Spec Delta

## MODIFIED Requirements

### Requirement: Resultados normalizados

El sistema SHALL convertir los reportes del framework a un resultado normalizado con `total`, `passed`, `failed`, `skipped`, `flaky`, `durationMs` y `source`. Solo MUST considerar reportes generados por la ejecución actual, ignorando reportes anteriores que sigan en disco. Hoy el único formato soportado es JUnit XML (`surefire-reports`, `failsafe-reports` y resultados de test de Gradle), buscado dentro del proyecto y en el directorio de build que el proyecto declare fuera de él.

#### Scenario: Reportes antiguos en disco

- **WHEN** existen reportes JUnit XML de una ejecución anterior y la actual no genera ninguno
- **THEN** la Execution no tiene resultado normalizado

#### Scenario: Directorio de build fuera del proyecto

- **WHEN** el `pom.xml` declara `<build><directory>` fuera del proyecto (por ejemplo `${user.home}/.cache/maven-builds/${project.artifactId}`) y la ejecución genera allí sus reportes JUnit
- **THEN** la Execution tiene resultado normalizado a partir de esos reportes
