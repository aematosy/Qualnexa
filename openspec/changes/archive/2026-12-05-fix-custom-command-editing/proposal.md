# Proposal

## Why

El diálogo de configuración de ejecución rompe los Custom Command al guardarlos: separa los argumentos por espacios sin respetar comillas (`sh -c 'echo hola; exit 1'` se convierte en `sh -c "'echo" "hola;" …`), al recargarlos los une con espacios (un argumento con espacios se parte al volver a guardar) y además envía el comando sin sus variables de entorno, borrando las que estuvieran configuradas. La ejecución resultante puede terminar en un estado engañoso (PASSED sin haber corrido los tests).

## What Changes

- El campo "Arguments" acepta comillas simples, comillas dobles y `\` como en una shell POSIX, y se convierte en la lista exacta de argumentos.
- Al recargar un Custom Command, los argumentos se muestran entrecomillados de forma que volver a guardar produce exactamente la misma lista.
- Una comilla sin cerrar se señala en el diálogo y no se guarda ni se prepara la ejecución.
- Guardar desde el diálogo conserva las variables de entorno del Custom Command (el diálogo no las edita).
- Fuera de alcance: expansión de variables, globs o sustituciones de shell (los argumentos se pasan literales al proceso, que se lanza sin shell); editar variables de entorno desde la UI.

## Capabilities

### New Capabilities

<!-- Ninguna. -->

### Modified Capabilities

- `project-registry`: nuevo requisito sobre cómo se editan y guardan los Custom Command desde la interfaz.

## Impact

- Frontend: nuevo `src/lib/command-line.ts` (tokenizar y entrecomillar), `components/ExecutionConfigurationDialog.tsx`, script `test` en `frontend/package.json` (`node --test`, sin dependencias nuevas).
- Backend y API: sin cambios (ya reciben y guardan la lista de argumentos).
