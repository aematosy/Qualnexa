## Why

Un proyecto Serenity cuyo runner declara `tags = "${tags}"` ejecuta 0 tests si se lanza todo, una feature o un scenario: Cucumber busca una etiqueta llamada literalmente `${tags}`. Solo funcionaba por etiqueta.

## What Changes

- Si el único filtro de los runners es ese hueco sin valor, las selecciones sin etiquetas envían `cucumber.filter.tags` con una expresión que cumplen todos los scenarios.
- Un filtro real del proyecto (`not @ignore`, o un valor en el `pom.xml`) se respeta.

## Capabilities

### Modified Capabilities

- `framework-execution`: selección en runners que esperan las etiquetas.

## Impact

Solo `backend/src/adapters/execution/cucumber/`. No cambia el núcleo ni los proyectos.
