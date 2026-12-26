## ADDED Requirements

### Requirement: Respuesta con muchos usuarios

El dashboard y los reportes SHALL calcularse una sola vez para quienes piden lo mismo, mientras no cambie ninguna ejecución y como máximo durante 15 segundos. Los listados de ejecuciones MUST NOT leer los tests de cada una.

#### Scenario: Varias personas abren el dashboard

- **WHEN** varias personas piden el mismo dashboard a la vez
- **THEN** se calcula una vez y todas reciben el mismo resultado

#### Scenario: Termina una ejecución

- **WHEN** termina una ejecución y alguien vuelve a pedir el dashboard
- **THEN** el resultado la incluye
