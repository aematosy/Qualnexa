## ADDED Requirements

### Requirement: Rutas iguales en todos los sistemas

Las rutas y los identificadores de los tests SHALL escribirse con `/` en macOS, Linux y Windows, para que la selección, los resultados y el catálogo se refieran al mismo test.

#### Scenario: Un test elegido en Windows

- **WHEN** se ejecuta un solo test de un proyecto en Windows
- **THEN** corre solo ese test y su resultado queda enlazado con él
