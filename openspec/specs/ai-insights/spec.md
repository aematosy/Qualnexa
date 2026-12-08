# ai-insights Specification

## Purpose

Interpretar con agentes de IA los resultados reales almacenados por Qualnexa (fallos, inestabilidad, tendencias) mediante un proveedor configurable, de forma asíncrona, persistida y sin exponer secretos.

## Requirements

### Requirement: Proveedor de IA configurable

El sistema SHALL usar el proveedor y el modelo configurados (Settings o variables del backend), elegidos de un catálogo que incluye Anthropic Claude, OpenAI, Google Gemini, GitHub Models, Azure OpenAI, OpenRouter, Groq, Mistral, DeepSeek, xAI, Ollama, LM Studio y cualquier servidor compatible con la API de OpenAI. Las credenciales MUST leerse solo en el backend y nunca devolverse al frontend. Si el proveedor no está configurado, el sistema MUST indicarlo y MUST NOT producir análisis simulados.

#### Scenario: Proveedor sin configurar

- **WHEN** se pide un análisis y el proveedor no tiene credenciales o modelo
- **THEN** la respuesta indica qué falta y no se crea ningún resultado

#### Scenario: Estado sin secretos

- **WHEN** el frontend consulta el estado de la IA
- **THEN** recibe proveedor, modelo y si está listo, pero ninguna clave

#### Scenario: Gemini

- **WHEN** un `ADMIN` elige Google Gemini, guarda su clave y el modelo `gemini-2.5-flash`
- **THEN** los análisis de IA usan Gemini y "Test connection" muestra la respuesta del modelo

### Requirement: Triage de una ejecución

Para una ejecución `FAILED`, `ERROR` o `TIMEOUT`, el sistema SHALL producir un análisis con un resumen, un nivel de riesgo y, por cada fallo (o por el error técnico si no hay fallos), un veredicto (`PRODUCT_BUG`, `TEST_BUG`, `ENVIRONMENT`, `TEST_DATA`, `FLAKY`, `INFRASTRUCTURE`, `UNKNOWN`), una confianza entre 0 y 1, la causa raíz, las evidencias y una corrección sugerida, a partir del mensaje, el stacktrace, el código del test, su histórico reciente y el final del log.

#### Scenario: Ejecución fallida de Pytest

- **WHEN** se analiza una ejecución con `test_rejects_negative_prices` fallando por un assert
- **THEN** el análisis tiene una entrada para ese test con veredicto, confianza, causa raíz y corrección sugerida

#### Scenario: Ejecución con error técnico

- **WHEN** se analiza una ejecución `ERROR` sin resultados de tests
- **THEN** el análisis explica la causa técnica a partir del log

### Requirement: Análisis asíncronos y persistidos

Cada análisis y cada turno del asistente SHALL crearse en estado `RUNNING`, ejecutarse en segundo plano y terminar en `COMPLETED` o `FAILED` con su error. Los análisis MUST guardarse con proveedor, modelo y fecha, y el último de cada sujeto MUST poder consultarse sin repetir la llamada.

#### Scenario: Consultar un análisis guardado

- **WHEN** se abre una ejecución ya analizada
- **THEN** se muestra el último análisis guardado sin llamar al proveedor

### Requirement: Asistente con herramientas de solo lectura

El asistente SHALL responder preguntas sobre los resultados usando únicamente herramientas de solo lectura sobre los datos de Qualnexa y MUST registrar qué herramientas usó en cada turno, con un límite de iteraciones.

#### Scenario: Pregunta sobre fallos recientes

- **WHEN** se pregunta qué falló en las últimas ejecuciones
- **THEN** el asistente consulta las ejecuciones y sus fallos con herramientas y responde citando proyectos y tests reales

### Requirement: Secretos fuera del proveedor

Antes de enviar logs, mensajes o código al proveedor, el sistema SHALL ocultar los valores que parecen secretos (contraseñas, tokens, cabeceras `Authorization`, claves de API).

#### Scenario: Token en un log

- **WHEN** el log contiene `Authorization: Bearer abc.def.ghi`
- **THEN** el texto enviado contiene `Authorization: Bearer [REDACTED]`

### Requirement: Modelos disponibles del proveedor

Un `ADMIN` SHALL poder pedir la lista de modelos disponibles del proveedor configurado y elegir uno de ella, o escribir un nombre a mano. Si el proveedor no permite listar modelos o la consulta falla, SHALL mostrarse el motivo sin impedir escribir el modelo.

#### Scenario: Listar modelos de OpenRouter

- **WHEN** un `ADMIN` con OpenRouter configurado pulsa "Load models"
- **THEN** ve un desplegable con buscador con los modelos que devuelve OpenRouter y puede elegir uno

#### Scenario: Lista no disponible

- **WHEN** el proveedor responde con error al listar modelos
- **THEN** se muestra el error del proveedor y el campo de modelo sigue editable

### Requirement: Capacidades del proveedor

Cada proveedor del catálogo SHALL declarar si admite salida estructurada con JSON Schema, solo modo JSON o ninguna, y si admite herramientas. Los análisis SHALL pedir el mejor formato disponible y validar siempre la respuesta contra su esquema. El asistente SHALL informar de forma clara cuando el modelo no admite herramientas en vez de fallar sin explicación.

#### Scenario: Proveedor solo con modo JSON

- **WHEN** se ejecuta un triage con un proveedor que solo admite modo JSON
- **THEN** la petición usa modo JSON con el esquema en las instrucciones y el resultado se valida igual que con los demás

### Requirement: GitHub Copilot

El catálogo MUST NOT incluir un proveedor que use la API interna de GitHub Copilot. Settings SHALL explicar que los modelos de GitHub se usan mediante GitHub Models con un token de GitHub.

#### Scenario: Buscar Copilot

- **WHEN** un `ADMIN` busca "Copilot" en el selector de proveedores
- **THEN** ve la explicación y el acceso a GitHub Models
