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

El SDK comprueba que `MCP-Protocol-Version`, `Mcp-Method` y `Mcp-Name` coincidan con el cuerpo (`-32020`) y rechaza versiones desconocidas (`-32022`, diciendo cuáles sirven). La lista de tools se puede guardar un minuto y solo por esa conexión (`cacheScope: private`). No hay páginas: son como mucho 12 tools, y los resultados ya tienen tope.

**Retirada de lo anterior.** Cada llamada queda en Settings → Activity con su versión.

1. Mientras alguna aplicación conectada use una versión anterior, se mantiene.
2. Se puede retirar cuando Claude, Codex, Copilot y Antigravity hayan llamado con 2026-07-28 y pasen 90 días (lo que dura la actividad) sin llamadas anteriores.
3. Retirarlo es borrar `legacy.ts` y su línea en `mcp-routes.ts`: el SDK responde entonces a esas aplicaciones con la versión que necesitan.

### Permisos

| Permiso | Da | Por defecto |
|---|---|---|
| `mcp:projects:read` | `list_projects` | Sí |
| `mcp:runs:read` | `list_executions`, `get_execution`, `get_test_history`, `compare_runs` | Sí |
| `mcp:reports:read` | `quality_overview`, `search_failures`, `find_flaky_tests`, `find_slow_tests`, `get_ai_triage` | Sí |
| `mcp:artifacts:read` | `get_execution_logs` | Sí |
| `mcp:source:read` | `get_test_source` | **No** |

- El de código solo se da si la persona lo activa, aunque la aplicación lo pida. Se da y se quita al momento en AI Insights → Your AI apps.
- Una aplicación solo ve en la lista las tools que puede usar. Si llama a otra, la versión moderna recibe 403 `insufficient_scope` con el permiso que falta; las anteriores, un mensaje.
- `qualnexa.read` equivale a los cuatro básicos. Las aplicaciones ya conectadas los conservan, sin código.
- No existe un permiso para todo. `mcp:runs:execute` y `mcp:runs:cancel` no existen todavía.

### Resultado seguro (proyección)

```text
Dato original (guardado, intacto) → proyección → modelo cerrado → aplicación de IA
```

`mcp/projection/` no censura el dato original: **construye otro**, campo por campo, y lo valida con un modelo cerrado (`results.ts`). Un campo que nadie puso en el modelo no puede salir. Una tool sin proyección no se ofrece.

| Dato | Sin `mcp:source:read` | Con el permiso |
|---|---|---|
| Error | Frase fija de Qualnexa, números esperado y recibido, tipo, archivo y línea | También el texto del error |
| Log | Hechos: recuento de tests, código de salida, estados, errores conocidos. Lo demás solo se cuenta (`withoutDetail`) | También el texto de las líneas |
| Análisis de IA | Veredicto, confianza, responsable, riesgo, y tests que sean de esa ejecución | También la explicación |
| Código | No | Solo de un test del catálogo del propio espacio |
| Carpetas, variables, secretos, HTML, informes en bruto | No | No |

- Lo que no se reconoce **no sale**: es al revés que un filtro por patrones, que deja salir lo que no reconoce.
- Buscar fallos sin el permiso solo compara nombres y categoría, para que no se pueda adivinar un texto preguntando.
- Los nombres de proyectos y tests sí salen: son lo que se consulta. Van en una línea y sin los parámetros entre corchetes.

### Consultas que calcula Qualnexa

Para que el modelo no tenga que leer muchas ejecuciones ni hacer cuentas. Solo con ejecuciones guardadas (`core/analytics/run-insights.ts`).

| Tool | Qué contesta | Regla |
|---|---|---|
| `compare_runs` | Qué cambió entre dos ejecuciones del mismo proyecto | Sin base, la última anterior que pasó. Más lento: 1,5 veces y 500 ms o más, como en Compare |
| `find_flaky_tests` | Tests inestables de 7, 14 o 30 días | Pasó al reintentar, pasó y falló con el mismo commit, o cambió dos veces o más en el mismo entorno y rama |
| `find_slow_tests` | Los que más tardan y los que tardan más que antes | Mediana de las veces que pasó, por entorno. "Más que antes" pide tres ejecuciones en cada periodo |

- Un test que se rompió o se arregló una vez **no** es inestable aquí. El Dashboard y `quality_overview` sí lo cuentan: llaman inestable a todo el que pasó y falló en el periodo.
- `testsWithFewRuns` dice de cuántos tests no se puede opinar.

### Token

Firmado por Qualnexa, con la dirección para la que vale, una hora de vida y la conexión a la que pertenece. Permisos, cuenta y espacio se leen de la base de datos en cada petición, así que quitarlos es inmediato. No se acepta en la dirección, no se pasa al SDK ni a otros servicios, y los de GitHub, Google u otros se rechazan.

### Actividad

Cada llamada anota: cuándo, persona, espacio, aplicación, operación, identificador de lo pedido, permiso necesario, resultado (`ALLOWED`, `DENIED`, `LIMITED`, `FAILED`), milisegundos, versión e identificador de la petición. No anota lo que se preguntó, lo que se contestó, tokens ni secretos. Lo que no parece un identificador se guarda como `not valid`. La ven los administradores de ese espacio, 90 días. Listar tools y los tokens no válidos no se anotan ahí; los segundos van al log del servidor con su motivo y sin el token.

### Quién es la aplicación: CIMD y DCR

- **CIMD → preferido.** El identificador es una dirección `https` de quien hizo la aplicación (por ejemplo, `claude.ai` o `chatgpt.com`) y Qualnexa lee allí su nombre y a dónde se le puede responder. Se anuncia con `client_id_metadata_document_supported`, y la pantalla de Allow muestra ese dominio.
- **DCR → respaldo para clientes anteriores.** La aplicación se registra sola y su nombre no está comprobado: no se muestra dominio. Se mantiene.

Leer ese documento es una petición a una dirección que elige quien pregunta. Sus límites:

| Límite | Valor |
|---|---|
| Dirección | `https`, puerto 443, sin usuario, contraseña, `?` ni `#` |
| Red | Solo direcciones públicas. Se comprueba la dirección a la que se conecta, en el mismo paso: un nombre que cambia de respuesta no sirve para entrar |
| Redirecciones | 0 |
| Tiempo | 5 segundos en total |
| Tamaño | 10 KB |
| Memoria | Lo que diga `max-age`, 24 horas como mucho; `no-store` se respeta; 200 documentos |
| Lo que se envía | `Accept` y el nombre del sitio. Ni tokens, ni cookies, ni nada de la persona |
| Lo que se responde si falla | Siempre lo mismo, sin decir por qué |

Pruebas: `core/connections/client-identity-network.test.ts`.

### Una conexión por aplicación

| Tabla | Qué es |
|---|---|
| `app_grants` | La conexión: persona + identidad de la aplicación (única), permisos, último uso, estado |
| `app_connections` | Cada inicio de sesión, por ejemplo uno por computadora. Puede lo suyo **y** lo de su conexión, nunca más |
| `app_consents` | Lo que la persona decidió, en orden. Solo se añade |

- Pedir más permisos cambia la misma conexión y lo anota en Activity.
- **Disconnect app** termina todos sus inicios de sesión, en todas las computadoras. La pantalla dice cuántos hay y lo avisa antes. Al volver, es la misma fila con su historial.
- Una aplicación registrada por DCR que vuelve con CIMD al mismo sitio pasa a una sola fila, con el historial de las dos y sin sumar permisos. Al revés no: un nombre sin comprobar no entra en una conexión comprobada.
- Dos instalaciones de la misma aplicación comparten fila: CIMD identifica a la aplicación, no a la computadora.

### Límites por minuto

120 por aplicación conectada, 240 por persona, 600 por espacio, y 30 por aplicación en cada tool que lee mucho (`quality_overview`, `search_failures`, `compare_runs`, `find_flaky_tests`, `find_slow_tests`, `get_test_history`, `get_execution_logs`, `get_test_source`). El recuento está detrás de `RateLimitStore`; hoy lo cumple `InMemoryRateLimitStore`, que vale mientras Qualnexa sea un solo proceso. **Si Qualnexa pasa a varias instancias, hay que cambiarlo por uno compartido antes**: si no, cada una contaría por su cuenta y el límite real se multiplicaría. No hace falta tocar `gate.ts`.

### Clientes reales

Probados el 2026-12-27 contra una copia local. El cliente es el real; el modelo que decide llamar era uno simulado, para no depender de él.

| Cliente | Registro | Protocolo | Resultado |
|---|---|---|---|
| Claude Code 2.1.358 | CIMD | 2026-07-28 | Completo: conectar, listar, llamar, renovar, pedir más, quitar, desconectar |
| Codex 0.180.0-alpha.5.1 | CIMD, y DCR forzado | 2025-06-18 | Completo |
| OpenCode 1.19.6 | DCR | 2025-11-25 | Completo; el permiso de código se da en Your AI apps |
| VS Code / Copilot, Claude web y escritorio, Antigravity | | | Sin probar |

### Pendiente

- El Qualnexa publicado no lee archivos de proyectos: allí `get_test_source` contesta que no hay código, y el permiso da el texto de errores, logs y análisis, que incluye los fragmentos de código.
- Claude web y de escritorio se conectan desde los servidores de Anthropic: solo se pueden probar con la dirección publicada.
- VS Code / Copilot y Antigravity, sin probar.
- Un error que Qualnexa no reconoce llega sin explicación a quien no tiene el permiso de código: se le dice que abra la ejecución.
- Una aplicación anterior a 2026-07-28 no ve la tool de código hasta que vuelve a listar.
- Los límites están en memoria.
