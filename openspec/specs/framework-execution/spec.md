# framework-execution Specification

## Purpose

Definir cómo Qualnexa traduce la selección de tests y el entorno de un plan a la invocación nativa de cada framework, y cómo actúa cuando un framework no puede aplicar lo pedido.

## Requirements

### Requirement: Selección exacta de tests

Para proyectos Karate y para proyectos basados en Cucumber (Serenity BDD, Cucumber), la ejecución SHALL ejecutar exactamente la selección del plan: todos los tests, una feature, uno o varios scenarios, o los que cumplan una expresión de tags (opcionalmente limitada a una feature).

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

### Requirement: Selección no aplicable

Cuando la selección del plan no es "todos los tests" y el framework del proyecto no puede aplicarla, el sistema MUST NOT ejecutar todo el proyecto en silencio: el plan SHALL incluir un check `test-selection` en `BLOCKED` si se usaría la receta de build, o en `WARNING` si se usará un Custom Command (que se ejecuta tal cual, sin aplicar la selección).

#### Scenario: Framework sin estrategia de selección

- **WHEN** se planifica la ejecución de una feature en un proyecto cuyo framework no admite selección por feature y sin Custom Command
- **THEN** el plan queda `BLOCKED` con un check `test-selection` que lo explica

#### Scenario: Custom Command con selección parcial

- **WHEN** se planifica una selección parcial en un proyecto con Custom Command
- **THEN** el plan incluye un check `test-selection` en `WARNING` indicando que el comando se ejecuta sin aplicar la selección

### Requirement: Entorno del framework

El entorno elegido en el plan SHALL pasarse con la propiedad que el framework usa para seleccionar entorno: `karate.env` para Karate y `environment` para Serenity BDD, salvo que el proyecto declare otra propiedad para el entorno en su build.

#### Scenario: Entorno en Serenity

- **WHEN** se ejecuta un plan de un proyecto Serenity con entorno `ci`
- **THEN** el comando incluye `-Denvironment=ci` y Serenity aplica la configuración del entorno `ci` de `serenity.conf`
