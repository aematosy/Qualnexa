# Spec Delta

## ADDED Requirements

### Requirement: Tests que el framework no ejecuta

Cuando el framework de un proyecto nunca ejecuta los tests con ciertas etiquetas (en Karate, `@ignore`), el plan SHALL incluir un check que lo indique: `BLOCKED` si todos los tests seleccionados llevan esas etiquetas y `WARNING` si solo algunos.

#### Scenario: Scenario con @ignore

- **WHEN** se planifica un scenario de Karate cuyo feature está etiquetado `@ignore`
- **THEN** el plan queda `BLOCKED` explicando que Karate nunca ejecuta tests con `@ignore`

#### Scenario: Selección mixta

- **WHEN** se planifica `@api` y parte de esos scenarios llevan `@ignore`
- **THEN** el plan es ejecutable con un aviso de cuántos tests no se ejecutarán
