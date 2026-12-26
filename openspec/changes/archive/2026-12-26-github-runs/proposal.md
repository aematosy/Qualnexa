## Why

El usuario quiere ejecutar desde la página publicada tanto lo que tiene en GitHub, con su equipo apagado, como los proyectos de su equipo, y añadir estos sin escribir un comando por cada uno.

## What Changes

- Un proyecto se conecta a un workflow de GitHub Actions: Run lo inicia, lo sigue, lo cancela y sus resultados completan esa misma ejecución.
- Settings → GitHub: la clave de acceso, cifrada, y su comprobación.
- Un equipo puede autorizar una carpeta general; en la página se elige cuáles de sus proyectos añadir o quitar.

## Capabilities

### New Capabilities

- `github-runs`: ejecutar en GitHub Actions desde Qualnexa.

### Modified Capabilities

- `connected-computers`: elegir proyectos de una carpeta autorizada.
- `hosted-mode`: también se ejecuta en GitHub.
- `execution-lifecycle`: un reinicio no interrumpe lo que ocurre en GitHub.

## Impact

Backend (`core/github`, `api/github-routes.ts`, ingesta, `core/runners`, `runner/`), interfaz y `docs/`. Dependencia nueva: `yaml`, para leer los workflows.
