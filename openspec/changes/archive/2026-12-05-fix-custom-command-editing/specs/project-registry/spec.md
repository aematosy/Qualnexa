# Spec Delta

## ADDED Requirements

### Requirement: Edición del Custom Command

La interfaz SHALL convertir el texto de argumentos de un Custom Command en una lista de argumentos con reglas de una shell POSIX: separación por espacios, comillas simples literales, comillas dobles con escapes `\"`, `\\`, `\$` y `` \` ``, y `\` fuera de comillas. Al mostrar un Custom Command guardado MUST entrecomillar sus argumentos de modo que guardarlo de nuevo produzca la misma lista, y al guardarlo MUST conservar los campos que la interfaz no edita, como las variables de entorno.

#### Scenario: Argumento entrecomillado

- **WHEN** el usuario escribe `-c 'echo hola; exit 1'` como argumentos
- **THEN** se guardan exactamente dos argumentos: `-c` y `echo hola; exit 1`

#### Scenario: Volver a guardar sin cambios

- **WHEN** el usuario abre un Custom Command guardado y lo guarda sin editarlo
- **THEN** su lista de argumentos y sus variables de entorno no cambian

#### Scenario: Comilla sin cerrar

- **WHEN** el texto de argumentos tiene una comilla sin cerrar
- **THEN** la interfaz muestra el error y no guarda las preferencias ni prepara la ejecución

#### Scenario: Sin interpretación de shell

- **WHEN** los argumentos contienen `$HOME`, `*` o `;` fuera de comillas
- **THEN** se pasan al proceso como texto literal, sin expandirlos
