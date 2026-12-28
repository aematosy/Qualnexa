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

### Requirement: Analista con skills

El triage SHALL investigar con herramientas de solo lectura cuando el contexto inicial no basta, con un máximo de rondas, y MUST NOT ejecutar ni cambiar nada. SHALL aplicar las skills de las herramientas de la ejecución y las del tipo de trabajo, y MUST guardar cuáles usó y qué consultó. Si el modelo no admite herramientas o agota las rondas, SHALL concluir con lo encontrado. Lo específico de cada framework MUST vivir en su skill, fuera del núcleo.

#### Scenario: Comparar con la última ejecución buena

- **WHEN** falla un test de Cypress que antes pasaba y el analista compara con la última ejecución buena
- **THEN** el análisis muestra las skills de Cypress y de comparación, y lo que consultó

#### Scenario: Framework sin skill

- **WHEN** falla una ejecución de un framework sin skill propia
- **THEN** el análisis usa las skills del tipo de trabajo

### Requirement: Análisis automático de los fallos

Al terminar una ejecución en `FAILED`, `ERROR` o `TIMEOUT`, el sistema SHALL analizarla sin que nadie lo pida si hay un proveedor listo, la opción está activa y no se alcanzó el límite de análisis automáticos de las últimas 24 horas (20 por defecto). MUST hacerlos de uno en uno y MUST NOT repetir una ejecución ya analizada. El resultado SHALL verse en el reporte de la ejecución.

#### Scenario: Límite alcanzado

- **WHEN** falla una ejecución y el límite ya se alcanzó
- **THEN** no se analiza sola, y se puede pedir desde su reporte

### Requirement: Análisis sin esperas innecesarias

El análisis SHALL recibir desde el inicio la comparación con la última ejecución buena, consultar lo que falte en dos rondas como máximo y pedir poco razonamiento a los modelos que lo admiten y razonan mucho por defecto; si el modelo no lo admite, SHALL repetir sin esa opción. Mientras trabaja, MUST mostrar lo consultado y el resumen según se escribe. La prueba de conexión MUST terminar en 40 segundos con un mensaje que diga qué hacer.

#### Scenario: Modelo que tarda

- **WHEN** el modelo elegido no contesta a la prueba en 40 segundos
- **THEN** se avisa de que puede estar ocupado y de que se puede reintentar o elegir otro

#### Scenario: Ver la conclusión llegar

- **WHEN** el analista empieza a escribir
- **THEN** el reporte muestra el resumen a medida que llega

### Requirement: Calidad e inestabilidad por proyecto

El resumen de calidad y el análisis de tests inestables SHALL ser de un solo proyecto y un periodo de 7, 14 o 30 días, y MUST NOT enviar al proveedor datos de otros proyectos. La salud, las tasas y la comparación con el periodo anterior SHALL calcularlas Qualnexa, nunca el modelo. La lista de proyectos SHALL poner primero los que necesitan atención.

#### Scenario: Un proyecto falla y otro pasa
- **WHEN** `cypress-e2e` tiene 1 ejecución fallida y `karate-v2-demo` 3 correctas, y se pide el resumen de `cypress-e2e`
- **THEN** el resumen indica 0 % de 1 ejecución y no menciona `karate-v2-demo`

#### Scenario: Sin ejecuciones
- **WHEN** el proyecto elegido no tiene ejecuciones en el periodo
- **THEN** no se puede pedir el resumen y se explica el motivo

### Requirement: Volver a donde se estaba

Al salir de AI Insights y volver, o al recargar, la pantalla SHALL abrir la misma pestaña, proyecto, periodo, ejecución y conversación, con el análisis en curso y su tiempo real. Un enlace a una ejecución concreta SHALL tener prioridad. Lo recordado SHALL ser solo de esa pestaña del navegador y MUST borrarse al cerrar la sesión.

#### Scenario: Volver durante un análisis
- **WHEN** se pide el resumen de `karate-v2-demo`, se abre otra pantalla y se vuelve a AI Insights
- **THEN** aparece `karate-v2-demo` en Quality summary con su análisis en curso o ya terminado

### Requirement: Análisis en PDF

Un análisis terminado de un proyecto o de una ejecución SHALL poder descargarse en PDF, con sus textos y con gráficas hechas solo con resultados guardados. El PDF SHALL indicar el modelo, cuándo se analizó y la fecha y hora de cada ejecución. Lo que no tenga datos MUST omitirse, y el PDF MUST generarse en el navegador sin pedir recursos a otros sitios.

#### Scenario: Descargar el resumen de un proyecto
- **WHEN** se pulsa "Download PDF" en el resumen de `cypress-e2e`
- **THEN** se descarga un PDF solo de `cypress-e2e`, con sus gráficas, en el idioma del análisis

### Requirement: Números del PDF

Los números de un resumen o de los tests inestables MUST ser los de las ejecuciones que había al analizarse, aunque después haya otras. La salud SHALL mostrar de qué partes sale. El archivo SHALL llamarse con el proyecto, el tipo y el día.

#### Scenario: Ejecución posterior al análisis
- **WHEN** se descarga un resumen y después de escribirlo hubo otra ejecución
- **THEN** el PDF cuenta solo las ejecuciones que vio el analista

### Requirement: Reglas del equipo

Un `ADMIN` SHALL poder escribir reglas de su equipo (hasta 4000 caracteres), que el analista y el chat reciben junto a sus instrucciones, con los secretos ocultos.

#### Scenario: Regla del login

- **WHEN** las reglas dicen que ante un fallo del login en `ci` se revise primero el `.env`
- **THEN** el siguiente análisis recibe esa regla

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

### Requirement: Respuesta rápida en el chat

Cada pregunta del chat SHALL llegar al modelo con la calidad de los últimos 7 días, las últimas ejecuciones y, si la pregunta es de una ejecución, sus datos. Al modelo se le SHALL pedir el menor razonamiento que admita y MUST repetirse la petición con más si lo rechaza. Mientras espera, el chat SHALL mostrar los segundos y, si tarda, avisar.

#### Scenario: El modelo no admite razonar tan poco
- **WHEN** el modelo rechaza el nivel mínimo
- **THEN** se le pregunta con el nivel bajo, sin error para la persona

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

El catálogo SHALL ofrecer GitHub Copilot mediante su SDK oficial y un token de GitHub de quien tiene la suscripción, y MUST NOT usar su API interna. El proceso del SDK MUST arrancar sin archivos, comandos ni herramientas propias, sin recibir las variables del servidor, y solo con las herramientas de lectura de Qualnexa. Cada pregunta SHALL borrar su sesión al terminar.

#### Scenario: Token rechazado

- **WHEN** un `ADMIN` guarda un token que GitHub rechaza
- **THEN** ve que GitHub lo rechazó y qué permiso necesita, y el token no aparece en el mensaje

### Requirement: Respuesta en vivo y detenible

El chat SHALL mostrar la respuesta mientras se escribe y las consultas que hace el asistente. Quien preguntó SHALL poder detenerla: el turno queda `STOPPED` con lo escrito hasta entonces y la conversación puede continuar. Si el proveedor no admite envío por partes, la respuesta SHALL llegar completa.

#### Scenario: Detener una respuesta

- **WHEN** la persona pulsa Stop mientras se escribe
- **THEN** la petición al proveedor se cancela y se conserva el texto recibido

### Requirement: Elegir la IA en el chat

El chat SHALL ofrecer las IA que tienen clave y modelo, con la principal primero. Al cambiar de IA en una conversación, la nueva SHALL recibir solo lo que se dijo. Un `ADMIN` SHALL poder conectar otra con pasos guiados (clave, modelo y una pregunta de comprobación) sin cambiar la principal.

#### Scenario: Segunda IA

- **WHEN** Claude es la principal y un `ADMIN` conecta Gemini
- **THEN** el chat ofrece las dos y los análisis siguen usando Claude

### Requirement: Conversaciones por persona

Cada conversación SHALL pertenecer a la cuenta que la empezó: nadie más MUST verla, continuarla, detenerla ni borrarla. Las anteriores a esta regla, sin dueño, siguen visibles para el equipo.

#### Scenario: Conversación de otra persona

- **WHEN** alguien pide una conversación que no es suya
- **THEN** la respuesta es que no existe

### Requirement: Chat sin clave propia

Sin una IA con clave, el chat SHALL mostrar primero la aplicación de IA que la persona ya conectó, con la pregunta lista para llevarla allí, o cómo conectar una. La clave para el chat de Qualnexa SHALL presentarse como opcional y MUST avisar si el plan de la aplicación no sirve para ella.

#### Scenario: Claude ya conectado

- **WHEN** la persona tiene Claude conectado, no hay ninguna clave y abre el chat
- **THEN** ve que Claude está conectado y un botón para preguntar en Claude

### Requirement: Preguntar por una ejecución

El informe de una ejecución terminada SHALL ofrecer abrir el chat con ella cargada, y la pregunta MUST enviar al asistente cuál es.

#### Scenario: Ejecución fallida

- **WHEN** se pulsa "Ask about this run" en una ejecución fallida
- **THEN** el chat muestra de qué ejecución se habla y propone preguntas sobre su fallo

### Requirement: Qualnexa dentro de otras aplicaciones de IA

Qualnexa SHALL ofrecer sus herramientas de solo lectura por MCP (Streamable HTTP) en `/api/mcp`. Ninguna MUST ejecutar, cambiar ni borrar nada, y su salida MUST llevar los secretos ocultos. Cada conexión SHALL tener un límite de consultas por minuto.

#### Scenario: Preguntar desde Claude

- **WHEN** una aplicación conectada pregunta por qué falló una ejecución
- **THEN** recibe los datos reales de esa ejecución y el enlace a su informe

### Requirement: Permiso de las aplicaciones de IA

Una aplicación SHALL conectarse con OAuth 2.1 y PKCE, sin copiar tokens: una persona con sesión ve quién lo pide, qué podrá leer y adónde vuelve, y pulsa Allow. La respuesta MUST ir solo a una dirección registrada. El acceso SHALL durar una hora y renovarse con rotación; una renovación antigua usada de nuevo MUST anular la conexión. Desconectarla o desactivar la cuenta MUST cortar el acceso al instante.

#### Scenario: Desconectar

- **WHEN** la persona pulsa Disconnect en una aplicación
- **THEN** la siguiente petición de esa aplicación recibe 401

#### Scenario: Dirección no registrada

- **WHEN** se pide volver a una dirección que la aplicación no registró
- **THEN** no se redirige a nadie y se muestra el error

#### Scenario: Pide leer el código

- **WHEN** una aplicación pide también el código de las pruebas
- **THEN** la persona lo ve apagado y solo se da si lo activa
