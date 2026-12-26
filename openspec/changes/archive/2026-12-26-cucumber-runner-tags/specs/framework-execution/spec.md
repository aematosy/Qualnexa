## ADDED Requirements

### Requirement: Runners de Cucumber que esperan las etiquetas

Cuando el único filtro de etiquetas de los runners de un proyecto Cucumber es un hueco sin valor (`tags = "${tags}"`), una selección sin etiquetas SHALL ejecutar todos los scenarios seleccionados. Un filtro real del proyecto MUST seguir aplicándose.

#### Scenario: Feature en un runner con hueco

- **WHEN** se ejecuta una feature de un proyecto cuyo runner declara `tags = "${tags}"` sin valor en el `pom.xml`
- **THEN** se ejecutan todos los scenarios de esa feature

#### Scenario: Runner con filtro propio

- **WHEN** se ejecuta todo un proyecto cuyo runner declara `tags = "not @ignore"`
- **THEN** los scenarios con `@ignore` siguen sin ejecutarse
