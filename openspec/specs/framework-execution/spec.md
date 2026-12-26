# framework-execution Specification

## Purpose

Definir cómo Qualnexa traduce la selección de tests y el entorno de un plan a la invocación nativa de cada framework, y cómo actúa cuando un framework no puede aplicar lo pedido.

## Requirements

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

### Requirement: Selección no aplicable

Cuando la selección del plan no es "todos los tests" y el framework del proyecto no puede aplicarla, el sistema MUST NOT ejecutar todo el proyecto en silencio: el plan SHALL incluir un check `test-selection` en `BLOCKED` si se usaría la receta de build, o en `WARNING` si se usará un Custom Command (que se ejecuta tal cual, sin aplicar la selección).

#### Scenario: Framework sin estrategia de selección

- **WHEN** se planifica la ejecución de una feature en un proyecto cuyo framework no admite selección por feature y sin Custom Command
- **THEN** el plan queda `BLOCKED` con un check `test-selection` que lo explica

#### Scenario: Custom Command con selección parcial

- **WHEN** se planifica una selección parcial en un proyecto con Custom Command
- **THEN** el plan incluye un check `test-selection` en `WARNING` indicando que el comando se ejecuta sin aplicar la selección

### Requirement: Entorno del framework

El entorno elegido en el plan SHALL pasarse con la propiedad que el framework usa para seleccionar entorno: `karate.env` para Karate y `environment` para Serenity BDD, salvo que el proyecto declare otra propiedad para el entorno en su build. Para Playwright y Pytest MUST pasarse además como variable de entorno `QUALNEXA_ENVIRONMENT`; en Playwright, si coincide con un project de `playwright.config`, también como `--project`.

#### Scenario: Entorno en Serenity

- **WHEN** se ejecuta un plan de un proyecto Serenity con entorno `ci`
- **THEN** el comando incluye `-Denvironment=ci` y Serenity aplica la configuración del entorno `ci` de `serenity.conf`

#### Scenario: Entorno en Playwright

- **WHEN** se ejecuta un plan Playwright con entorno `chromium`, que es un project de su configuración
- **THEN** el comando incluye `--project chromium` y el proceso recibe `QUALNEXA_ENVIRONMENT=chromium`

#### Scenario: Entorno en Pytest

- **WHEN** se ejecuta un plan Pytest con entorno `qa`
- **THEN** el proceso recibe `QUALNEXA_ENVIRONMENT=qa`

### Requirement: Reportes pedidos por Qualnexa

Para los frameworks que no escriben JUnit XML por defecto (Playwright y Pytest), la ejecución SHALL pedir al framework un reporte JUnit XML en un directorio propio de esa ejecución, gestionado por Qualnexa y fuera del proyecto, sin modificar la configuración del proyecto ni sus reporters habituales de consola.

#### Scenario: Pytest con tests fallidos

- **WHEN** se ejecuta un proyecto Pytest donde falla 1 de 3 tests
- **THEN** la Execution termina en `FAILED` con resultado 3 tests, 2 pasados y 1 fallido

#### Scenario: Playwright sin reporter configurado

- **WHEN** se ejecuta un proyecto Playwright cuya configuración no declara reporter JUnit
- **THEN** la Execution tiene resultado normalizado y su log de consola sigue mostrando la salida habitual

### Requirement: Tests que el framework no ejecuta

Cuando el framework de un proyecto nunca ejecuta los tests con ciertas etiquetas (en Karate, `@ignore`), el plan SHALL incluir un check que lo indique: `BLOCKED` si todos los tests seleccionados llevan esas etiquetas y `WARNING` si solo algunos.

#### Scenario: Scenario con @ignore

- **WHEN** se planifica un scenario de Karate cuyo feature está etiquetado `@ignore`
- **THEN** el plan queda `BLOCKED` explicando que Karate nunca ejecuta tests con `@ignore`

#### Scenario: Selección mixta

- **WHEN** se planifica `@api` y parte de esos scenarios llevan `@ignore`
- **THEN** el plan es ejecutable con un aviso de cuántos tests no se ejecutarán

### Requirement: Filas de Examples elegidas

Una selección de tests SHALL poder indicar, por test, las líneas de las filas de Examples que se van a ejecutar; cada fila MUST ejecutarse una sola vez y su resultado MUST enlazarse con el scenario.

#### Scenario: Una fila de un outline de Karate

- **WHEN** se ejecuta `data-driven.feature:7` eligiendo solo la fila de la línea 17
- **THEN** se ejecuta un único test y su resultado se enlaza con `data-driven.feature:7`

#### Scenario: Dos filas del mismo feature

- **WHEN** se eligen las filas de las líneas 16 y 17
- **THEN** cada fila se ejecuta exactamente una vez

### Requirement: Reporte de Serenity por ejecución

Las ejecuciones de Serenity SHALL generar su reporte propio en el directorio de reportes de la ejecución, de modo que solo contenga los resultados de esa ejecución.

#### Scenario: Resultados anteriores en el proyecto

- **WHEN** el proyecto tiene resultados de Serenity de ejecuciones anteriores y se ejecuta un solo scenario
- **THEN** el reporte de la ejecución contiene solo ese scenario

### Requirement: Runners de Cucumber que esperan las etiquetas

Cuando el único filtro de etiquetas de los runners de un proyecto Cucumber es un hueco sin valor (`tags = "${tags}"`), una selección sin etiquetas SHALL ejecutar todos los scenarios seleccionados. Un filtro real del proyecto MUST seguir aplicándose.

#### Scenario: Feature en un runner con hueco

- **WHEN** se ejecuta una feature de un proyecto cuyo runner declara `tags = "${tags}"` sin valor en el `pom.xml`
- **THEN** se ejecutan todos los scenarios de esa feature

#### Scenario: Runner con filtro propio

- **WHEN** se ejecuta todo un proyecto cuyo runner declara `tags = "not @ignore"`
- **THEN** los scenarios con `@ignore` siguen sin ejecutarse
