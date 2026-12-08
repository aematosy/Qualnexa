# Spec Delta

## ADDED Requirements

### Requirement: Proyectos solo-CI

El sistema SHALL permitir registrar un proyecto sin código local (`sourceType` `CI`), identificado por un nombre único, cuyos resultados solo llegan por ingesta. Estos proyectos MUST NOT poder ejecutarse desde Qualnexa y no tienen catálogo de tests.

#### Scenario: Registrar un proyecto solo-CI

- **WHEN** se registra `checkout-web` como proyecto solo-CI
- **THEN** aparece en Projects marcado como "CI only", sin botón de ejecución, y se le pueden crear tokens de ingesta

#### Scenario: Intentar ejecutarlo

- **WHEN** se pide un plan de ejecución para un proyecto solo-CI
- **THEN** el plan queda `BLOCKED` indicando que sus resultados llegan desde CI
