# Design

## Context

- **Hoy:** `core/ai/config.ts` reconoce tres `AiProviderId` (`anthropic`, `openai`, `ollama`). Claude va con el SDK oficial (`AnthropicProvider`); los demás con `OpenAiCompatibleProvider`, que llama a `<baseUrl>/chat/completions` con `Bearer`, herramientas y `response_format: json_schema`.
- **Configuración:** sale de `effectiveEnv()` (Settings cifrado + entorno que manda). La pantalla de Settings → AI muestra tres tarjetas y un campo de modelo libre.
- **Análisis estructurados:** se validan con zod y un reintento (`completeStructured`), así que no dependen de que el proveedor garantice el esquema.

## Goals / Non-Goals

**Goals:**
- Añadir proveedores por configuración (catálogo), no con código nuevo por proveedor, salvo las particularidades de Azure.
- Lista real de modelos del proveedor.
- Comportamiento claro cuando un proveedor no admite JSON Schema o herramientas.

**Non-Goals:**
- Un modelo distinto por agente (triage, briefing, asistente). Posible ampliación.
- Proveedores sin API compatible con OpenAI que necesiten SDK propio (Vertex AI con cuentas de servicio, Bedrock con firma AWS). Pueden usarse mediante un gateway compatible (p. ej. LiteLLM) como "OpenAI-compatible (custom)".
- GitHub Copilot: no tiene API pública para terceros. Se usa GitHub Models.
- Coste o tokens por proveedor más allá de lo que ya se guarda (`usage`).

## Decisions

### 1. Catálogo declarativo (`core/ai/provider-catalog.ts`)

Cada entrada:
- **Identidad:** `id`, `label`, `kind` (`anthropic` | `openai-compatible` | `azure-openai`).
- **Conexión:** `defaultBaseUrl`, `keyEnv` (variable/clave de Settings del secreto, o ninguna si es local), `keyRequired` y `auth` (`bearer` | `api-key`).
- **Capacidades:** `structured` (`json_schema` | `json_object` | `prompt`) y `tools` (`true` | `false` | `model-dependent`).
- **Modelos:** `models` (`openai-list` = `GET <base>/models` | `anthropic-list` | `github-catalog` | `ollama` | `none`) y `modelHint` (ejemplos para el placeholder).
- **Presentación:** `docsUrl`, `badges` (`Local`, `Open models`, `Many models`).

Entradas (URLs y capacidades verificadas contra la documentación del proveedor al implementar):

| id | base | clave | structured | modelos |
|---|---|---|---|---|
| `anthropic` | SDK | `ANTHROPIC_API_KEY` (o `ant auth login`) | json_schema | anthropic-list |
| `openai` | `https://api.openai.com/v1` | `OPENAI_API_KEY` | json_schema | openai-list |
| `gemini` | `https://generativelanguage.googleapis.com/v1beta/openai` | `GEMINI_API_KEY` | json_schema | openai-list |
| `github` | `https://models.github.ai/inference` | `GITHUB_MODELS_TOKEN` | json_schema (según modelo) | github-catalog |
| `azure-openai` | `AZURE_OPENAI_ENDPOINT` | `AZURE_OPENAI_API_KEY` (cabecera `api-key`) | json_schema | none (el modelo es el nombre del despliegue) |
| `openrouter` | `https://openrouter.ai/api/v1` | `OPENROUTER_API_KEY` | json_schema (según modelo) | openai-list |
| `groq` | `https://api.groq.com/openai/v1` | `GROQ_API_KEY` | json_object | openai-list |
| `mistral` | `https://api.mistral.ai/v1` | `MISTRAL_API_KEY` | json_schema | openai-list |
| `deepseek` | `https://api.deepseek.com/v1` | `DEEPSEEK_API_KEY` | json_object | openai-list |
| `xai` | `https://api.x.ai/v1` | `XAI_API_KEY` | json_schema | openai-list |
| `ollama` | `http://127.0.0.1:11434/v1` | — | json_schema | ollama (`/api/tags`) |
| `lmstudio` | `http://127.0.0.1:1234/v1` | — | json_schema | openai-list |
| `openai-compatible` | `QUALNEXA_AI_BASE_URL` (obligatoria) | `QUALNEXA_AI_API_KEY` (opcional) | json_object | openai-list |

**Compatibilidad:**
- `QUALNEXA_AI_PROVIDER` sigue siendo la clave (su enum se amplía).
- `QUALNEXA_AI_BASE_URL` sigue sustituyendo la URL por defecto.
- Los valores antiguos (`anthropic`, `openai`, `ollama`) no cambian.

**Alternativa descartada:** una clase por proveedor. Duplica casi todo el código y obliga a tocar código para añadir uno.

### 2. Formato de respuesta según capacidad

`OpenAiCompatibleProvider` recibe `structured` del catálogo:
- `json_schema`: como hoy.
- `json_object`: `response_format: { type: "json_object" }` más el esquema JSON añadido al final de las instrucciones del sistema.
- `prompt`: solo el esquema en las instrucciones.

Siempre se extrae el primer objeto JSON del texto y se valida con zod, con el reintento existente. Si un proveedor marcado `json_schema` responde 400 por el formato (modelos de OpenRouter o GitHub que no lo admiten), se reintenta una vez con `json_object`, y la respuesta lo indica en el log del servidor.

### 3. Herramientas

Si el proveedor (o el error 400 del modelo) indica que no admite herramientas, el asistente devuelve un error claro: "El modelo X no admite herramientas: elige otro modelo para Ask Qualnexa". Triage y briefing no usan herramientas y funcionan igual.

### 4. Azure OpenAI

- **URL:** `<endpoint>/openai/deployments/<deployment>/chat/completions?api-version=<version>`.
- **Configuración:** `AZURE_OPENAI_ENDPOINT` (URL https) y `AZURE_OPENAI_API_VERSION` (por defecto una versión GA actual, validada al implementar). El "modelo" es el nombre del despliegue.
- **Autenticación:** cabecera `api-key`.

### 5. Listado de modelos (`GET /api/settings/ai/models`, ADMIN)

Usa la configuración efectiva actual: lo guardado en Settings más el entorno.
- **Por tipo de proveedor:**
  - `openai-list`: `GET <base>/models` → `data[].id`;
  - `anthropic-list`: `client.models.list()` del SDK;
  - `ollama`: `GET <host>/api/tags` → `models[].name`;
  - `github-catalog`: `GET https://models.github.ai/catalog/models` con el token → `id`, nombre y publicador.
- **Respuesta:** `{ models: [{ id, label?, owner? }], source }`, ordenada por nombre y limitada a 1.000.
- **Errores:** 502 con el mensaje del proveedor, sin la clave.
- **Caché:** 5 minutos por proveedor y URL.

### 6. Settings

- **Claves nuevas en el catálogo de Settings:** `GEMINI_API_KEY`, `GITHUB_MODELS_TOKEN`, `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_VERSION`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `MISTRAL_API_KEY`, `DEEPSEEK_API_KEY`, `XAI_API_KEY`, `QUALNEXA_AI_API_KEY`.
- **Proveedores:** el enum `QUALNEXA_AI_PROVIDER` incluye todos los ids del catálogo.
- **Interfaz:**
  - rejilla de proveedores con buscador e insignias;
  - al elegir uno, solo sus campos (clave, URL si aplica, endpoint, despliegue y versión para Azure);
  - "Load models" con desplegable y buscador;
  - texto de capacidades ("Structured output: JSON Schema · Tools: yes");
  - enlace "Get an API key".
- **Búsqueda de "Copilot":** muestra la nota de GitHub Models.

## Risks / Trade-offs

- **Las APIs "compatibles con OpenAI" difieren en detalles:** formatos de herramientas, `json_schema` estricto, nombres de modelos. *Mitigación:* validación con zod, reintento con `json_object` y mensajes de error del proveedor visibles en "Test connection". Las capacidades se marcan conservadoras.
- **Los catálogos y URLs de proveedores cambian:** la URL es editable (`QUALNEXA_AI_BASE_URL`) y la entrada custom cubre lo demás.
- **Coste:** listar modelos o probar la conexión hace llamadas reales y mínimas, solo cuando un `ADMIN` lo pide.
