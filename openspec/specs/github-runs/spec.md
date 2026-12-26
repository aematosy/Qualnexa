# github-runs Specification

## Purpose

Ejecutar desde Qualnexa los tests que corren en GitHub Actions: cómo se conecta un proyecto, quién puede iniciarlo y cómo llega su resultado.

## Requirements

### Requirement: Conectar un proyecto a GitHub

Un `ADMIN` SHALL poder conectar un proyecto de resultados a un workflow de un repositorio y una rama, con una clave guardada cifrada. Solo MUST admitirse un workflow que se pueda iniciar a mano. La interfaz SHALL avisar si no parece publicar sus resultados.

#### Scenario: Workflow que no se inicia a mano

- **WHEN** el workflow elegido no tiene `workflow_dispatch`
- **THEN** no se conecta y se explica qué le falta

#### Scenario: Clave rechazada

- **WHEN** GitHub no acepta la clave o esta no incluye el repositorio
- **THEN** la interfaz lo dice y la sesión de la persona continúa

### Requirement: Ejecutar en GitHub

Run SHALL iniciar el workflow con los valores que él mismo pide, validados, y crear una Execution `QUEUED` que pasa a `RUNNING` cuando GitHub empieza. El log MUST NOT mostrar esos valores. Repetir un plan MUST NOT iniciar otra vez el workflow.

#### Scenario: Run desde la página

- **WHEN** una persona autorizada pulsa Run en un proyecto conectado
- **THEN** el workflow empieza en GitHub y la Execution enlaza a su salida

#### Scenario: Cancelar

- **WHEN** alguien cancela una ejecución en curso
- **THEN** se cancela en GitHub y la Execution queda en `CANCELLED`

### Requirement: Resultado de una ejecución en GitHub

La primera publicación de esa ejecución de GitHub SHALL completar la Execution iniciada, sin crear otra. Si GitHub termina sin publicar, la Execution MUST quedar en `ERROR` con el motivo. Un fallo temporal al consultar GitHub MUST NOT terminarla.

#### Scenario: Llegan los resultados

- **WHEN** el workflow publica sus resultados
- **THEN** la Execution iniciada recibe estado, tests y reporte

#### Scenario: Termina sin resultados

- **WHEN** GitHub termina, incluso con éxito, y no llegó ninguna publicación
- **THEN** la Execution queda en `ERROR`, nunca en `PASSED`

### Requirement: Quién ejecuta en GitHub

Solo un `ADMIN` SHALL poder iniciar o cancelar un workflow, salvo que lo permita a los miembros para ese proyecto.

#### Scenario: Miembro sin permiso

- **WHEN** un `MEMBER` pide ejecutar un proyecto que no lo permite
- **THEN** recibe 403 y no se inicia nada en GitHub
