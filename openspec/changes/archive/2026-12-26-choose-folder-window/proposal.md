## Why

En la Qualnexa publicada, añadir un proyecto del equipo pedía escribir la ruta de una carpeta en un comando. El usuario espera elegirla en el explorador de archivos, como al subir una carpeta en la versión local.

## What Changes

- **Projects → Add project → On my computer** abre el explorador de archivos del equipo conectado y añade la carpeta elegida.
- La conexión del equipo, una sola vez, se hace en la misma ventana y ya no pide carpeta.

## Capabilities

### Modified Capabilities

- `connected-computers`: elegir la carpeta en una ventana del equipo.

## Impact

`runner/folder-picker.ts`, `runner/share-folder.ts`, `core/runners`, rutas `folder`, protocolo 3 del ejecutor, `AddFromComputer`, `ConnectComputer`.
