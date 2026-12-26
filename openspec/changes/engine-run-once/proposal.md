## Why

Una ejecución entregada dos veces podía correr dos veces, y detener los tests huérfanos en Windows dependía de buscar procesos después de la caída.

## What Changes

- El motor recuerda en disco qué ejecuciones empezó, solo su identificador, durante 90 días.
- Todo lo de una ejecución queda en `work/<executionId>/`.
- En Windows, un Job Object cierra el árbol entero con el motor. En macOS y Linux sigue el grupo de procesos con un vigilante.

## Capabilities

### Modified Capabilities

- `connected-computers`: una ejecución no se repite y carpeta única por ejecución.

## Impact

`backend/src/runner/` (`work.ts`, `windows-job.ts`, `guarded-executor.ts`, `worker.ts`, `start.ts`), `config/data-dir.ts` y el contexto asíncrono de `execution-queue.ts`. Sin cambios en API, adapters, parsers ni estados.
