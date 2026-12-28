## Why

Antes de publicar el MCP endurecido, el código se ocultaba reconociendo patrones, cada petición de permisos creaba otra conexión y las aplicaciones solo podían registrarse por DCR.

## What Changes

- El MCP entrega una proyección construida campo por campo, no el dato original censurado.
- CIMD preferido y DCR de respaldo.
- Una conexión por aplicación, con su historial de permisos.
- El recuento de límites queda detrás de un almacén reemplazable.

## Impact

- Specs: `ai-app-access`, `security-activity`
- Código: `backend/src/mcp`, `backend/src/core/connections`, migración 11, pantallas de Allow y Your AI apps
