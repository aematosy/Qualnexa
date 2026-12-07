# Proposal

## Why

AI Insights solo admite tres proveedores: Claude, OpenAI y Ollama. Los equipos ya tienen contratado otro (Gemini, GitHub, Azure, OpenRouter…), quieren modelos abiertos alojados en Groq, Mistral o DeepSeek, o los ejecutan en su propia infraestructura (LM Studio, vLLM). Además hoy hay que escribir el nombre del modelo a mano, sin saber cuáles existen.

## What Changes

- **Catálogo de proveedores** en Settings → AI provider, cada uno con su clave, URL por defecto y enlace a su documentación:
  - **Anthropic Claude.**
  - **OpenAI (ChatGPT).**
  - **Google Gemini:** clave de Google AI Studio, por su API compatible con OpenAI.
  - **GitHub Models:** con un token de GitHub; da acceso a modelos de OpenAI, Meta Llama, DeepSeek, Mistral, Phi y otros del catálogo de GitHub.
  - **Azure OpenAI:** endpoint, despliegue y versión de API propios.
  - **OpenRouter:** cientos de modelos, abiertos y comerciales, con una sola clave.
  - **Groq, Mistral, DeepSeek y xAI Grok.**
  - **Modelos locales:** Ollama y LM Studio.
  - **"OpenAI-compatible (custom)":** cualquier servidor con la API de OpenAI (vLLM, LocalAI, un gateway interno, LiteLLM…), con URL y clave opcionales.
- **GitHub Copilot como tal no se incluye:** no ofrece una API pública para usar sus modelos desde otras aplicaciones, y usar su API interna incumpliría sus condiciones. La forma oficial de usar esos modelos desde GitHub es **GitHub Models**, que sí se incluye.
- **Elegir modelo de una lista real:** "Load models" consulta al proveedor configurado sus modelos disponibles y los muestra en un desplegable con buscador. Sigue pudiéndose escribir un nombre a mano.
- **Capacidades por proveedor:** se registra si admite salida estructurada con JSON Schema, solo modo JSON o ninguna, y si admite herramientas. Los análisis piden la mejor que el proveedor tenga y siempre validan la respuesta; el asistente avisa si el proveedor o modelo elegido no admite herramientas.
- **"Test connection" verdadero para todos:** una llamada real mínima, también para Azure, GitHub Models, Gemini…
- Las claves siguen guardándose cifradas y las variables de entorno siguen mandando.

## Capabilities

### New Capabilities

(ninguna)

### Modified Capabilities

- `ai-insights`: "Proveedor de IA configurable" pasa de tres proveedores fijos a un catálogo de proveedores con modelos listados y capacidades por proveedor.

## Impact

- **Backend:**
  - `core/ai/provider-catalog.ts` (catálogo: tipo, URL, variable de la clave, capacidades, cómo listar modelos);
  - `readAiConfig` y `createAiProvider` usan el catálogo;
  - `OpenAiCompatibleProvider` admite el formato de respuesta según capacidad, la cabecera `api-key` y la URL de despliegue de Azure;
  - nueva ruta `GET /api/settings/ai/models` (solo `ADMIN`);
  - nuevas claves en el catálogo de Settings (una clave secreta por proveedor, endpoint y versión de Azure);
  - `AiProviderId` se amplía. Los análisis guardados con `anthropic`, `openai` u `ollama` siguen siendo válidos.
- **Frontend:** selector de proveedores en rejilla (con insignias "Local" y "Open models"), campos según el proveedor elegido, selector de modelos con carga y búsqueda, y avisos de capacidades.
- **Sin dependencias nuevas:** todo salvo Claude usa la API compatible con OpenAI por HTTP.
