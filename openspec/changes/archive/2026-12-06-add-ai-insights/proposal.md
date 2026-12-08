# Proposal

## Why

Qualnexa ya ejecuta, persiste, enlaza y agrega resultados reales de varios frameworks. El siguiente salto de valor es interpretarlos: explicar por qué falla una ejecución, distinguir un bug del producto de un test roto o de un problema de entorno, entender por qué un test es inestable y responder preguntas sobre la calidad sin tener que revisar reportes uno a uno. Es la fase 1 de la evolución hacia una plataforma de observabilidad de calidad, con ingesta de CI, entornos y ramas, y notificaciones en fases posteriores. Se construye sin romper lo existente.

## What Changes

- **Proveedor de IA configurable** (`QUALNEXA_AI_PROVIDER`):
  - `anthropic` (Claude, por defecto, con el SDK oficial y el modelo `claude-opus-5-5`);
  - `openai` (API de OpenAI);
  - `ollama` (modelos locales, sin salida de datos).

  Las credenciales solo viven en el backend (variables de entorno o `ant auth login`) y nunca llegan al frontend.
- **Agentes de análisis** sobre datos reales almacenados:
  - **Triage de ejecución**: por cada fallo (o por el error técnico de una ejecución `ERROR`/`TIMEOUT`) dan un veredicto (bug de producto, test roto, entorno, datos, inestable, infraestructura), confianza, causa raíz, evidencias y corrección sugerida. Usan el mensaje, el stacktrace, el código del test, su histórico y el final del log.
  - **Análisis de inestabilidad**: para los tests inestables del periodo, la causa probable y cómo estabilizarlos.
  - **Briefing de calidad**: resumen ejecutivo del periodo con riesgos y recomendaciones.
  - **Asistente "Ask Qualnexa"**: chat con herramientas de solo lectura (proyectos, dashboard, ejecuciones, fallos, histórico de un test, código de un test, logs). Se muestra el rastro de herramientas que usó.
- **Ejecución asíncrona y persistida**: cada análisis y cada turno de chat se crea, corre en segundo plano y se consulta. Los resultados se guardan (tablas `ai_analyses` y `ai_conversations`) y se reutilizan sin volver a pagar.
- **Redacción de secretos** (tokens, contraseñas, cabeceras de autorización, claves) antes de enviar texto al proveedor.
- **Nueva sección "AI Insights"** en la UI, con el estado del proveedor, Triage, Flaky, Briefing y Ask. Incluye un acceso desde el detalle de un reporte. Si el proveedor no está configurado se indica claramente y no se simula nada.

## Capabilities

### New Capabilities

- `ai-insights`: análisis asistido por IA de los resultados almacenados (proveedor, agentes, persistencia, privacidad).

### Modified Capabilities

(ninguna)

## Impact

- Backend:
  - `core/ai/*`: modelo, configuración, redacción, bucle de agente, agentes, servicio y almacén.
  - `adapters/ai/*`: Anthropic y OpenAI-compatible (OpenAI/Ollama).
  - `api/ai-routes.ts`.
  - Migración de base de datos 3.
  - Lectura del final de un log.
  - Dependencia `@anthropic-ai/sdk`.
- Frontend:
  - Sección `components/ai/*`.
  - Entrada en la barra lateral.
  - Botón en el detalle del reporte.
- Coste: las llamadas a Claude u OpenAI se facturan en la cuenta del usuario y solo se hacen a petición suya. Ollama no tiene coste.
