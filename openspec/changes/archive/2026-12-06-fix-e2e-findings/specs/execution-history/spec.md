# Spec Delta

## ADDED Requirements

### Requirement: Estado vigente en la sección Executions

La sección Executions SHALL reflejar el estado actual de las ejecuciones sin recargar la página: MUST actualizarse mientras haya ejecuciones activas o la sección esté abierta, incluidas las lanzadas fuera de esa pestaña.

#### Scenario: Ejecución que termina

- **WHEN** una ejecución mostrada como `RUNNING` termina
- **THEN** la sección la muestra terminada con su estado final en pocos segundos

#### Scenario: Ejecución lanzada por API

- **WHEN** con la sección Executions abierta se lanza una ejecución desde la API
- **THEN** aparece como activa sin recargar la página
