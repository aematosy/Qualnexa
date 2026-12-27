## Why

El Agent funciona aislado: Qualnexa no sabe qué equipos existen ni si están encendidos. Antes de ejecutar desde la nube hace falta enlazarlos de forma segura y ver su presencia.

## What Changes

- Conectar el Agent desde el navegador con Allow, sin copiar códigos ni comandos.
- Credencial propia de cada equipo en el almacén seguro del sistema, con reconexión y revocación.
- Presencia por heartbeat, con el estado del motor aparte, en Settings → Computers.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `desktop-agent`: identidad, conexión, reconexión y revocación.
- `connected-computers`: solicitudes de enlace, presencia y tabla de equipos.

## Impact

`agent/app/`, `agent/CLOUD.md`, `backend/src/core/runners/`, `api/runner-routes.ts`, `hosted-guard.ts`, una migración de `runners`, y la web. Quedan fuera: ejecutar desde la nube, bandeja, instaladores y actualizaciones.
