## Why

El MCP publicado tiene un solo permiso de lectura que incluye el código, no deja registro y habla una versión anterior del protocolo.

## What Changes

- Versión 2026-07-28 junto a las anteriores, separadas.
- Permisos por capacidad, con el código aparte y apagado.
- Registro de cada llamada y límites por persona, espacio, aplicación y tool.

## Capabilities

### New Capabilities

- `ai-app-access`: qué puede leer una aplicación de IA conectada y cómo se controla.

### Modified Capabilities

- `ai-insights`: el permiso que se pide a la persona.
- `security-activity`: registro de las aplicaciones de IA.

## Impact

`backend/src/mcp`, `core/connections`, `api/mcp-routes.ts`, migración 10, AI Insights → Your AI apps y Settings → Activity.
