# MCP de Qualnexa

## 1. Inventario de lo publicado (1.34.1, antes del endurecimiento)

Leído del código, no supuesto.

| Punto | Estado |
|---|---|
| Versión | `2025-11-25` por defecto; acepta también `2025-06-18`, `2025-03-26` y `2024-11-05` |
| SDK | Ninguno: JSON-RPC escrito a mano en `backend/src/api/mcp-routes.ts`. `package.json` no tiene paquetes de MCP |
| Transporte | Streamable HTTP, solo `POST` con respuesta JSON; `GET` y `DELETE` dan 405; acepta lotes de hasta 20 |
| Endpoint | `/api/mcp` (en Render, `https://qualnexa.onrender.com/api/mcp`) |
| `initialize` / `initialized` | Los contesta, pero no guarda nada: cada petición vale por sí sola |
| `Mcp-Session-Id` | No lo emite ni lo lee |
| Autenticación | OAuth 2.1 propio con PKCE S256 y registro dinámico. Token de acceso firmado (HMAC) de una hora; renovación con rotación |
| Audiencia | Se comprueba `resource` al autorizar, pero el token no la lleva dentro |
| Usuario y espacio | Token → fila de `app_connections` → cuenta activa → `account.workspace`. Ningún argumento los cambia |
| Tools | `list_projects`, `quality_overview`, `list_executions`, `get_execution`, `get_test_history`, `get_test_source`, `get_execution_logs`, `search_failures`, `get_ai_triage` |
| Resources y prompts | No hay |
| Scopes | Uno: `qualnexa.read` |
| Límite | 120 llamadas por minuto y conexión; 30 registros por minuto en total |
| Auditoría | Ninguna |

**Por dónde puede salir código de las pruebas**

- `get_test_source` lo devuelve directamente. En la web publicada `readTestSource` se niega a leer archivos, así que allí responde que no hay código; en una instalación local sí lo entrega.
- `get_ai_triage` puede citarlo: el análisis recibe el código y lo menciona en la causa, la evidencia y el arreglo.
- `get_execution_logs`, `get_execution` y `search_failures` pueden llevar trozos de código que imprime la herramienta y rutas de la computadora.

**Clientes probados:** SDK oficial v1 (1.32) y cliente oficial v2 (2.6) en local; Claude con plan Pro en Render, comprobado por el usuario. Codex, Copilot en VS Code y Antigravity: sin probar.
