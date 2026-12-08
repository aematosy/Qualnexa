# Design

## Context

Ver proposal.md. `resolveProcessOutcome` trataba un resultado con `total = 0` como "sin resultados" y, con exit 0, devolvía `PASSED`.

## Decisions

1. **Reporte vacío = `ERROR`** independientemente del exit code: el framework dejó constancia de que no ejecutó nada. "Sin reporte y exit 0" sigue siendo `PASSED` (Custom Command sin JUnit), sin cambios.
2. **`skippedLabels` en el descriptor del framework**, no en el núcleo: el planner solo compara etiquetas genéricas; cada adapter declara las suyas.

## Risks / Trade-offs

- [Runners con filtros propios distintos de `@ignore`] → el check del plan no los ve; el `ERROR` por reporte vacío los cubre al ejecutar.
