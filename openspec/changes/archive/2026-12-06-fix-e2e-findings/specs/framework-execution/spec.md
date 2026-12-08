# Spec Delta

## MODIFIED Requirements

### Requirement: Selección exacta de tests

Para proyectos Karate, para proyectos basados en Cucumber (Serenity BDD, Cucumber), y para proyectos Playwright y Pytest, la ejecución SHALL ejecutar exactamente la selección del plan: todos los tests, un contenedor (feature, spec o archivo de tests), uno o varios tests, o los que cumplan una expresión de etiquetas (tags o markers), opcionalmente limitada a un contenedor.

#### Scenario: Una feature de Serenity

- **WHEN** se ejecuta un plan de un proyecto Serenity con selección `CONTAINER` de una feature
- **THEN** solo se ejecutan los scenarios de esa feature

#### Scenario: Un scenario de Serenity

- **WHEN** se ejecuta un plan de un proyecto Serenity con selección `TESTS` de un scenario
- **THEN** solo se ejecuta ese scenario (todos sus ejemplos si es un Scenario Outline)

#### Scenario: Tags limitados a una feature

- **WHEN** se ejecuta un plan Cucumber con selección `LABELS` y una feature indicada
- **THEN** solo se ejecutan los scenarios de esa feature que cumplen la expresión de tags

#### Scenario: Karate sigue igual

- **WHEN** se ejecuta un plan Karate por tag, feature o scenario
- **THEN** se ejecuta exactamente esa selección, como hasta ahora

#### Scenario: Un test de Pytest dentro de una clase

- **WHEN** se ejecuta un plan Pytest con selección `TESTS` de un test definido en una clase `Test*`
- **THEN** solo se ejecuta ese test

#### Scenario: Marker de Pytest

- **WHEN** se ejecuta un plan Pytest con selección `LABELS` de `@smoke`
- **THEN** solo se ejecutan los tests marcados con `@pytest.mark.smoke`

#### Scenario: Spec de Playwright

- **WHEN** se ejecuta un plan Playwright con selección `CONTAINER` de un archivo spec
- **THEN** solo se ejecutan los tests de ese archivo

#### Scenario: Un test de Playwright

- **WHEN** se ejecuta un plan Playwright con selección `TESTS` de un test que comparte título con otro test del mismo proyecto
- **THEN** solo se ejecuta el test elegido, identificado por su archivo y línea

#### Scenario: Karate con varios runners

- **WHEN** se ejecutan todos los tests de un proyecto Karate con varios runners JUnit, uno de los cuales cubre todas las features
- **THEN** cada scenario se ejecuta una sola vez, en ese runner
