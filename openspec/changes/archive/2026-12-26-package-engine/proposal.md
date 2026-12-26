## Why

Un equipo nuevo necesita hoy Node.js, Git y la carpeta de Qualnexa para ejecutar tests. El futuro Agent debe funcionar sin nada de eso, y su base es el motor actual en un paquete propio.

## What Changes

- El motor del ejecutor se empaqueta con el Node.js oficial para macOS (Apple e Intel), Windows y Linux.
- Un workflow genera los paquetes y usa cada uno en su sistema.
- Sin cambios en ejecuciones, API, página ni `npm run runner`.

## Capabilities

### New Capabilities

- `engine-package`: motor de Qualnexa que se ejecuta sin Node.js instalado.

## Impact

`agent/`, `runner/engine.ts`, `runner/start.ts` (separado de `main.ts` sin cambiarlo), `e2e/demo-projects.mjs`, `.github/workflows/engine.yml`.
