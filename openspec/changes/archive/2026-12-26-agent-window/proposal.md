## Why

El motor ya se ejecuta sin Node.js ni Git, pero solo desde una terminal y sin forma de elegir carpeta. Hace falta la app de escritorio que lo contenga.

## What Changes

- App mínima de Tauri 2 que lanza el motor, comprueba el protocolo y muestra su estado.
- Elegir una carpeta con la ventana del sistema, autorizarla y mostrar lo que el motor descubre en ella.
- Modo `ipc` del motor: mensajes JSON versionados por stdin/stdout.

## Capabilities

### New Capabilities

- `desktop-agent`: ventana del Agent, ciclo de vida del motor y carpeta autorizada.

### Modified Capabilities

- `engine-package`: contrato con el Agent.

## Impact

`agent/app/` (nuevo), `agent/IPC.md`, `backend/src/runner/` (`engine.ts`, `ipc.ts`, `ipc-protocol.ts`, `authorized-folder.ts`), `config/allowed-roots.ts` y CI. Sin cambios en adapters, parsers, Execution ni API. Quedan fuera: Allow, nube, ejecución, bandeja, instaladores y actualizaciones.
