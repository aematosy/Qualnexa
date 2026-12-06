# test-explorer Specification

## Purpose

Permitir leer, desde Qualnexa, el código de cada test del catálogo (scenario Gherkin, bloque de Playwright, función de Pytest) y sus datos de Examples, para entender y preparar lo que se va a ejecutar.

## Requirements

### Requirement: Código fuente de un test

El sistema SHALL devolver, para un test del catálogo de un proyecto, su código fuente: para Gherkin, el scenario con sus tags, su Background y sus Examples; para Playwright, el bloque `test(...)`; para Pytest, la función con sus decoradores; con la ruta y las líneas. MUST rechazar los tests que no estén en el catálogo y los archivos fuera del proyecto.

#### Scenario: Scenario Outline de Karate

- **WHEN** se pide el código de `data-driven.feature:7`, un Scenario Outline con dos filas de Examples
- **THEN** se devuelve el scenario en Gherkin, su Background y una tabla de Examples con las dos filas y sus líneas

#### Scenario: Test de Playwright

- **WHEN** se pide el código de un test de Playwright
- **THEN** se devuelve el bloque `test(...)` completo en TypeScript

#### Scenario: Test desconocido

- **WHEN** se pide el código de un id que no está en el catálogo
- **THEN** la respuesta es 404

### Requirement: Datos de Examples desde archivo

Cuando los Examples se cargan desde un archivo CSV (`read('…csv')`), el sistema SHALL mostrar sus filas como vista previa e indicar que se ejecutan juntas.

#### Scenario: Examples desde CSV

- **WHEN** se pide el código de `csv-data-driven.feature:7`
- **THEN** sus Examples tienen origen `file`, el archivo de datos y sus filas
