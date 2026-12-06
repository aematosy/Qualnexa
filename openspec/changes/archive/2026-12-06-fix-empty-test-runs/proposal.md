# Proposal

## Why

Una ejecución de Karate sobre un scenario de un feature etiquetado `@ignore` terminó en `PASSED` con 0 tests: el runner del proyecto (`tags("~@ignore")`) y Karate excluyen ese tag, el JUnit XML lista 0 tests y Qualnexa daba la ejecución por buena. Un resultado vacío no prueba nada, y el plan debía haber avisado de que esa selección nunca se ejecuta.

## What Changes

- Un reporte que lista 0 tests termina en `ERROR` (aunque el exit code sea 0), con un mensaje que indica cuántos tests se planificaron y las causas probables (tags excluidos como `@ignore`, filtros del runner).
- Los frameworks pueden declarar etiquetas que nunca ejecutan (`skippedLabels`; Karate: `@ignore`). El plan añade el check "Skipped by the framework": `BLOCKED` si toda la selección lleva esas etiquetas, `WARNING` si solo parte.

## Capabilities

### New Capabilities

(ninguna)

### Modified Capabilities

- `execution-lifecycle`: "Estados de ejecución" añade el escenario de reporte vacío.
- `framework-execution`: nuevo requisito "Tests que el framework no ejecuta".

## Impact

- Backend: `execution-outcome.ts` (+test), `execution-service.ts` (pasa los tests planificados), `FrameworkDescriptor.skippedLabels`, adapter de Karate, `execution-planner.ts` (+test nuevo).
- Los proyectos Karate ya registrados deben re-inspeccionarse para el check del plan; el `ERROR` por reporte vacío aplica sin re-inspección.
