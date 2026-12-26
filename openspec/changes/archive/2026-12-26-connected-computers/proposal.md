## Why

La versión publicada solo mostraba resultados de un CI. El usuario quiere ejecutar desde ella los tests de su equipo, sin GitHub y sin abrir una Qualnexa local cada vez.

## What Changes

- Un ejecutor que se instala una vez en un equipo (macOS, Linux o Windows), arranca con él y ejecuta las carpetas que se le indiquen.
- El botón Run de la versión publicada funciona con los proyectos de ese equipo; si está apagado, la ejecución espera.
- Settings → Computers: conectar, ver el estado, permitir a los miembros y desconectar.
- El servidor publicado sigue sin ejecutar nada.

## Capabilities

### New Capabilities

- `connected-computers`: equipos que ejecutan los tests de una Qualnexa publicada.

### Modified Capabilities

- `hosted-mode`: se puede ejecutar, pero solo en un equipo conectado.
- `execution-lifecycle`: un reinicio no interrumpe lo que ocurre en un equipo conectado.

## Impact

Backend (`core/runners`, `api/runner-routes.ts`, `runner/`, tabla `runners`), interfaz y `docs/`. Sin dependencias nuevas.
