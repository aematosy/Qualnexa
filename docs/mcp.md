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

---

## 2. Después del endurecimiento (1.35.0)

### Versiones y compatibilidad

Una sola dirección, `/api/mcp`, y dos caminos separados que no comparten decisiones de protocolo:

| Petición | Quién contesta | Archivo |
|---|---|---|
| Trae su versión dentro (`_meta`), 2026-07-28 | SDK oficial `@modelcontextprotocol/server` 2.6.0, sin sesión ni `initialize` | `backend/src/mcp/modern.ts` |
| No la trae: `2025-11-25` y anteriores | El código que ya estaba publicado | `backend/src/mcp/legacy.ts` (temporal) |

Los separa `isLegacyRequest` del propio SDK, no una regla nuestra. La dirección no cambia porque es la que ya tienen guardada las aplicaciones conectadas y porque los clientes nuevos prueban primero la versión moderna en ella.

El SDK comprueba que `MCP-Protocol-Version`, `Mcp-Method` y `Mcp-Name` coincidan con el cuerpo (`-32020`) y rechaza versiones desconocidas (`-32022`, diciendo cuáles sirven). La lista de tools se puede guardar un minuto y solo por esa conexión (`cacheScope: private`). No hay páginas: son como mucho 9 tools, y los resultados ya tienen tope.

**Retirada de lo anterior.** Cada llamada queda en Settings → Activity con su versión.

1. Mientras alguna aplicación conectada use una versión anterior, se mantiene.
2. Se puede retirar cuando Claude, Codex, Copilot y Antigravity hayan llamado con 2026-07-28 y pasen 90 días (lo que dura la actividad) sin llamadas anteriores.
3. Retirarlo es borrar `legacy.ts` y su línea en `mcp-routes.ts`: el SDK responde entonces a esas aplicaciones con la versión que necesitan.

### Permisos

| Permiso | Da | Por defecto |
|---|---|---|
| `mcp:projects:read` | `list_projects` | Sí |
| `mcp:runs:read` | `list_executions`, `get_execution`, `get_test_history` | Sí |
| `mcp:reports:read` | `quality_overview`, `search_failures`, `get_ai_triage` | Sí |
| `mcp:artifacts:read` | `get_execution_logs` | Sí |
| `mcp:source:read` | `get_test_source` | **No** |

- El de código solo se da si la persona lo activa, aunque la aplicación lo pida. Se da y se quita al momento en AI Insights → Your AI apps.
- Una aplicación solo ve en la lista las tools que puede usar. Si llama a otra, la versión moderna recibe 403 `insufficient_scope` con el permiso que falta; las anteriores, un mensaje.
- `qualnexa.read` equivale a los cuatro básicos. Las aplicaciones ya conectadas los conservan, sin código.
- No existe un permiso para todo. `mcp:runs:execute` y `mcp:runs:cancel` no existen todavía.

### Código sin permiso

`tool-policy.ts` revisa **todo** resultado antes de que salga: quita las líneas de código que imprimen Playwright, Cypress, Jest, pytest, Python, Cucumber, Serenity y Karate, y del análisis de IA quita la evidencia, el arreglo y lo citado. Las carpetas de la computadora se quitan siempre, también con permiso.

**Límite conocido:** el texto libre se limpia por formas conocidas. Si una prueba imprime su propio código de otra manera en un log, esa línea no se reconoce.

### Token

Firmado por Qualnexa, con la dirección para la que vale, una hora de vida y la conexión a la que pertenece. Permisos, cuenta y espacio se leen de la base de datos en cada petición, así que quitarlos es inmediato. No se acepta en la dirección, no se pasa al SDK ni a otros servicios, y los de GitHub, Google u otros se rechazan.

### Actividad

Cada llamada anota: cuándo, persona, espacio, aplicación, operación, identificador de lo pedido, permiso necesario, resultado (`ALLOWED`, `DENIED`, `LIMITED`, `FAILED`), milisegundos, versión e identificador de la petición. No anota lo que se preguntó, lo que se contestó, tokens ni secretos. Lo que no parece un identificador se guarda como `not valid`. La ven los administradores de ese espacio, 90 días. Listar tools y los tokens no válidos no se anotan ahí; los segundos van al log del servidor con su motivo y sin el token.

### Límites por minuto

120 por aplicación conectada, 240 por persona, 600 por espacio, y 30 por aplicación en cada tool que lee mucho (`quality_overview`, `search_failures`, `get_test_history`, `get_execution_logs`, `get_test_source`). En memoria: valen mientras Qualnexa sea un solo proceso.

### Pendiente

- Registro de clientes: se usa DCR, que la versión nueva admite pero ya no recomienda. Falta CIMD.
- Al pedir un permiso más, la aplicación crea otra conexión y la anterior sigue en la lista hasta desconectarla.
- Sin comprobar con Claude, Codex, Copilot y Antigravity reales en la versión nueva.
- Los límites están en memoria: con varios procesos harían falta en la base de datos.
