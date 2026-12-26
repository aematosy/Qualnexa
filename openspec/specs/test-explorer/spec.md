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

Cuando los Examples se cargan desde un archivo CSV o Excel (`read('…csv')`, `read('…xlsx')`; en Excel, la primera hoja), el sistema SHALL mostrar sus filas e indicar que se ejecutan juntas.

#### Scenario: Examples desde CSV

- **WHEN** se pide el código de `csv-data-driven.feature:7`
- **THEN** sus Examples tienen origen `file`, el archivo de datos y sus filas

#### Scenario: Examples desde Excel

- **WHEN** un Scenario Outline lee sus Examples de `data/users.xlsx`
- **THEN** sus Examples tienen origen `file`, formato `xlsx`, el nombre de la hoja y sus filas

### Requirement: Edición de datos de Examples

El sistema SHALL permitir sustituir las filas de una tabla de Examples (editar, añadir y borrar filas) y guardarlas en su origen: la tabla en línea del `.feature`, o el archivo CSV o Excel del que se leen. La cabecera MUST conservarse, cada fila MUST tener tantos valores como la cabecera y no MUST haber filas vacías. Si el archivo cambió desde que se leyó, el guardado MUST rechazarse sin escribir nada.

#### Scenario: Añadir una fila en línea

- **WHEN** se guarda la tabla de `data-driven.feature` con una fila nueva `'lastname' | 'Smith'`
- **THEN** el `.feature` contiene la tabla alineada con esa fila y la fila se puede ejecutar sola

#### Scenario: Añadir una fila a un CSV

- **WHEN** se guarda una fila nueva en los Examples de `csv-data-driven.feature`
- **THEN** la fila se añade al CSV con su mismo formato y la siguiente ejecución la incluye

#### Scenario: Archivo modificado fuera de Qualnexa

- **WHEN** se intenta guardar con una versión que ya no coincide con el archivo
- **THEN** la respuesta es 409 y el archivo no cambia

#### Scenario: Fila con un número de valores incorrecto

- **WHEN** una fila tiene menos valores que la cabecera
- **THEN** la respuesta es 422 y el archivo no cambia

### Requirement: Rutas iguales en todos los sistemas

Las rutas y los identificadores de los tests SHALL escribirse con `/` en macOS, Linux y Windows, para que la selección, los resultados y el catálogo se refieran al mismo test.

#### Scenario: Un test elegido en Windows

- **WHEN** se ejecuta un solo test de un proyecto en Windows
- **THEN** corre solo ese test y su resultado queda enlazado con él
