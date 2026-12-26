## Why

El motor guardaba en el disco del equipo una base con el estado de sus ejecuciones. Si moría a mitad quedaban restos que nadie limpiaba, y los tests seguían corriendo solos. La nube debe ser la única fuente de verdad antes de construir el Agent.

## What Changes

- La base embebida del motor vive solo en memoria.
- Los archivos de una ejecución se borran cuando la nube confirma que los tiene; si no, se guardan 7 días.
- Un motor que muere detiene sus tests, y la misma ejecución nunca se repite sola.
- El paquete no incluye la ventana actual para elegir carpeta.

## Capabilities

### Modified Capabilities

- `connected-computers`: estado temporal, limpieza e interrupciones.
- `engine-package`: sin ventana para elegir carpeta.

## Impact

`backend/src/runner/` (`work.ts`, `guarded-executor.ts`, `start.ts`, `worker.ts`, `client.ts`), `pid` en `ProcessHandle` y `agent/test/`. Sin cambios en ExecutionPlan, ExecutionJob, adapters, parsers, clasificación ni API.
