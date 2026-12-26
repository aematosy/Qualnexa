## MODIFIED Requirements

### Requirement: Vista general por entorno o rama

El sistema SHALL mostrar, para la dimensión elegida (entorno o rama), el proyecto (o todos) y el periodo (7, 14, 30 o 60 días), una fila por cada valor visto en las ejecuciones terminadas del periodo, con ejecuciones, pass rate, duración media, último estado, fecha de la última ejecución y pass rate diario, calculados con las reglas del Dashboard (las canceladas y las `NO_RESULTS` no cuentan).

#### Scenario: Entornos de un proyecto

- **WHEN** en Compare se elige la dimensión entorno, el proyecto `playwright-demo` y 14 días, con 3 ejecuciones en `qa` (todas pasan) y 2 en `staging` (una falla)
- **THEN** se ven dos filas: `qa` con 3 ejecuciones y 100 % de pass rate, y `staging` con 2 ejecuciones y 50 %
