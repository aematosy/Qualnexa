# Tasks

## 1. Backend

- [x] 1.1 `core/ai/provider-catalog.ts` con las entradas del diseño (URLs, claves y capacidades contrastadas con la documentación de cada proveedor); `AiProviderId` ampliado; `readAiConfig` y `createAiProvider` basados en el catálogo, compatibles con los valores actuales (tests).
- [x] 1.2 `OpenAiCompatibleProvider`: formato según capacidad (`json_schema` / `json_object` / instrucciones), reintento con `json_object` ante 400 de formato, extracción de JSON, cabecera `api-key` y URL de despliegue de Azure, error claro cuando el modelo no admite herramientas (tests con `fetch` simulado).
- [x] 1.3 Claves nuevas en el catálogo de Settings (secretos cifrados) y `GET /api/settings/ai/models` (OpenAI-list, Anthropic, Ollama, catálogo de GitHub; caché 5 min; 502 con el error del proveedor) (tests de ruta).

## 2. Frontend

- [x] 2.1 Settings → AI provider: rejilla con buscador e insignias, campos por proveedor, "Load models" con desplegable y buscador, capacidades, enlace a la clave, nota de Copilot → GitHub Models.

## 3. Validación y documentación

- [x] 3.1 Typecheck, tests, build y `openspec validate --all --strict`.
- [x] 3.2 Pruebas reales: Ollama (listar modelos, test, triage) y LM Studio/custom si está disponible; el resto con `fetch` simulado salvo que el usuario configure su clave en Settings (entonces "Test connection" y "Load models" reales). Revisión visual de la pantalla.
- [x] 3.3 CONTEXTO.md (proveedores admitidos, Copilot → GitHub Models, decisiones y bitácora).
