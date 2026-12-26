## MODIFIED Requirements

### Requirement: Salud por proyecto

El sistema SHALL devolver para cada proyecto registrado sus ejecuciones del periodo, su pass rate, sus últimas ejecuciones (estado, fecha) y su duración media, incluyendo los proyectos sin ejecuciones. Un proyecto sin código en Qualnexa SHALL mostrar como número de tests los de su última ejecución.

#### Scenario: Proyecto nuevo

- **WHEN** un proyecto está registrado pero nunca se ejecutó
- **THEN** aparece con 0 ejecuciones y sin pass rate

#### Scenario: Proyecto que publica desde CI

- **WHEN** la última publicación de un proyecto sin código trae 14 tests
- **THEN** el dashboard muestra 14 tests para ese proyecto
