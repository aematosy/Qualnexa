# Tasks

## 1. Base

- [x] 1.1 Modelo de IA, configuración por entorno, redacción de secretos y bucle de agente (tests con un proveedor simulado).
- [x] 1.2 Proveedores: Anthropic (SDK oficial) y OpenAI-compatible (OpenAI/Ollama) (tests de mapeo con un transporte simulado).
- [x] 1.3 Migración 3 (`ai_analyses`, `ai_conversations`) y almacén (tests).

## 2. Agentes

- [x] 2.1 Recolección de contexto de una ejecución (fallos, código, histórico, log) y agente de triage con salida validada.
- [x] 2.2 Agentes de inestabilidad y briefing.
- [x] 2.3 Asistente con herramientas de solo lectura y rastro de herramientas.
- [x] 2.4 Servicio asíncrono, recuperación al arrancar y rutas `/api/ai/*`.

## 3. Frontend

- [x] 3.1 Sección AI Insights: estado del proveedor, Triage, Flaky, Briefing y Ask; acceso desde el detalle del reporte.

## 4. Validación

- [x] 4.1 Typecheck, tests, build y `openspec validate --all --strict`.
- [x] 4.2 Verificación real con Ollama (`qwen3:14b`): triage de ejecuciones reales de Pytest, Playwright y Karate, análisis de inestabilidad, briefing y asistente con herramientas; UI en el navegador.
- [x] 4.3 CONTEXTO.md (roadmap de fases y configuración de la IA).
