## MODIFIED Requirements

### Requirement: Identidad de un test en el histórico

Un test SHALL identificarse por su test del catálogo cuando está enlazado y, si no, por suite y nombre, de modo que los resultados locales y de CI enlazados al mismo test del catálogo formen un único histórico. El número de línea que algunos reportes anteponen al nombre MUST NOT formar parte de la identidad; el número de ejemplo de un outline sí.

#### Scenario: Mismo test desde local y CI

- **WHEN** una ejecución local y una publicada desde CI tienen resultados enlazados al test del catálogo `tests/cart.spec.ts:12`, con títulos de suite distintos
- **THEN** ambos resultados aparecen en el mismo histórico

#### Scenario: Test que cambia de línea

- **WHEN** `[1:8] Crear reserva` pasa a ser `[2:15] Crear reserva` en la misma suite
- **THEN** conserva su histórico

#### Scenario: Ejemplos de un outline

- **WHEN** una ejecución trae `[2.1:36] Crear` pasado y `[2.2:36] Crear` fallido
- **THEN** son dos tests, y la interfaz los muestra como ejemplo 1 y ejemplo 2
