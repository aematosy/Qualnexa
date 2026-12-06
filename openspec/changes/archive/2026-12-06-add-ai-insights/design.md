# Design

## Context

Ver proposal.md. Los datos que necesitan los agentes ya existen:
- ejecuciones con resultados por test enlazados al catálogo;
- logs estructurados;
- código fuente de cada test (`readTestSource`);
- análisis de periodo (`buildDashboard`, `buildReports`).

## Decisions

1. **Capa de proveedor propia** (`AiProvider.complete`), con mensajes neutros (texto, llamada a herramienta, resultado de herramienta) y el contenido nativo del proveedor guardado en cada turno del asistente. Así se reenvían tal cual los bloques de razonamiento de Claude dentro del bucle de herramientas. La implementación de Claude usa el SDK oficial con:
   - `claude-opus-5-5` por defecto;
   - razonamiento adaptativo (siempre activo en ese modelo) y `effort` configurable;
   - salidas estructuradas con `output_config.format`;
   - `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`) por si el modelo rechaza una petición;
   - comprobación de `stop_reason` (`refusal` y `max_tokens`).

   OpenAI y Ollama comparten una implementación OpenAI-compatible (`/chat/completions` con `tools` y `response_format`).
2. **Bucle de agente manual** en lugar de Tool Runner o Managed Agents: el bucle tiene que funcionar igual con los tres proveedores y las herramientas leen la base de datos local de Qualnexa. Tiene un límite de 8 iteraciones, valida con zod la entrada de cada herramienta y devuelve los errores como resultado de herramienta.
3. **Salida estructurada validada**: los agentes de triage, inestabilidad y briefing piden JSON con esquema y lo validan con zod. Si el JSON no es válido, se reintenta una vez indicando el error.
4. **Contexto acotado**:
   - hasta 12 fallos por ejecución (los repetidos se agrupan por firma);
   - stacktrace de hasta 4.000 caracteres;
   - código del test de hasta 120 líneas;
   - 10 resultados previos del test;
   - 120 últimas líneas de log, de hasta 300 caracteres cada una.

   Todo pasa por la redacción de secretos.
5. **Asíncrono en el servidor**: `POST` crea el registro y lanza el trabajo, y la UI consulta el estado cada 1,5 s. Hay un único trabajo por sujeto a la vez. Al arrancar, los análisis que quedaron `RUNNING` pasan a `FAILED`, igual que las ejecuciones interrumpidas.
6. **Configuración por entorno**:
   - `QUALNEXA_AI_PROVIDER`, `QUALNEXA_AI_MODEL`, `QUALNEXA_AI_BASE_URL` y `QUALNEXA_AI_EFFORT`;
   - credenciales: `ANTHROPIC_API_KEY` o `ant auth login`, y `OPENAI_API_KEY`.

   Para OpenAI y Ollama el modelo es obligatorio: no se adivinan nombres de modelo.

## Risks / Trade-offs

- [Coste en Claude u OpenAI] → solo bajo demanda; los resultados se guardan y se reutilizan; el contexto está acotado.
- [Datos sensibles hacia un proveedor externo] → redacción de secretos, aviso en la UI y opción local con Ollama.
- [Modelos locales menos capaces] → el JSON se valida, se reintenta una vez y el error se muestra si sigue sin ser válido.

## Roadmap (fases siguientes, no incluidas)

2. Ingesta CI/CD: API con token para publicar JUnit/Allure desde GitHub Actions, GitLab y Jenkins, con rama, commit y entorno.
3. Comparación de entornos y ramas, e histórico por test.
4. Notificaciones: Slack, Microsoft Teams y Email, ante fallos nuevos, inestabilidad o caídas de pass rate, con un resumen de la IA.
5. Landing pública y cuentas de equipo.
