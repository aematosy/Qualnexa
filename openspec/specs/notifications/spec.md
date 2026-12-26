# notifications Specification

## Purpose

Avisar al equipo en Slack, Microsoft Teams o por correo cuando la calidad empeora (ejecuciones fallidas, regresiones, tests inestables nuevos, caídas de pass rate) o se recupera, con el contexto necesario para actuar y, si se pide, el análisis de la IA.

## Requirements

### Requirement: Canales de notificación

Un `ADMIN` SHALL poder crear, editar, desactivar, borrar y probar canales de tipo Slack (incoming webhook), Microsoft Teams (webhook) y email (lista de destinatarios). La URL de un webhook MUST guardarse cifrada y MUST NOT devolverse completa ni escribirse en logs. Un `MEMBER` MUST recibir 403 en toda la gestión de notificaciones.

#### Scenario: Crear un canal de Slack

- **WHEN** un `ADMIN` crea el canal "QA alerts" con una URL de incoming webhook de Slack
- **THEN** el listado muestra el canal con el host del webhook y sus últimos 4 caracteres, nunca la URL completa

#### Scenario: Member sin acceso

- **WHEN** un `MEMBER` lista o crea canales
- **THEN** la respuesta es 403

### Requirement: Webhooks permitidos

Las URLs de webhook SHALL ser HTTPS y pertenecer a hosts conocidos del proveedor (Slack: `hooks.slack.com`; Teams: dominios de webhooks de Office y Power Automate/Logic Apps), salvo que `QUALNEXA_NOTIFICATIONS_ALLOW_ANY_HOST` sea `true`. Una URL no permitida MUST rechazarse con 400 sin guardarse.

#### Scenario: URL interna

- **WHEN** se intenta guardar un canal de Slack con `http://10.0.0.5/hook`
- **THEN** la respuesta es 400 y el canal no se crea

### Requirement: Prueba de un canal

Cada canal SHALL poder probarse enviando un mensaje de ejemplo real; el resultado (enviado o error del proveedor) SHALL mostrarse y quedar en el histórico.

#### Scenario: Probar Teams

- **WHEN** un `ADMIN` pulsa "Send test" en un canal de Teams
- **THEN** el canal recibe una tarjeta de ejemplo y la interfaz muestra que se envió

### Requirement: Reglas de notificación

Un `ADMIN` SHALL poder definir reglas con nombre, estado activo, eventos (ejecución fallida, regresión, nuevo test inestable, caída de pass rate con su umbral, recuperado), filtros opcionales (proyectos, entornos, ramas con comodín `*`, origen local/CI) y uno o más canales destino. Una regla sin canales o sin eventos MUST rechazarse.

#### Scenario: Regla para una rama de release

- **WHEN** existe una regla de regresiones con filtro de rama `release/*` y llega una ejecución de `release/2.1` con una regresión
- **THEN** se notifica; una ejecución de `main` con una regresión no dispara esa regla

### Requirement: Eventos de una ejecución terminada

Al terminar una ejecución (lanzada desde Qualnexa o publicada desde CI) el sistema SHALL evaluar los eventos sin retrasarla: **ejecución fallida** (`FAILED`, `ERROR`, `TIMEOUT`); **regresión** (tests que pasaron en la ejecución anterior del mismo proyecto, entorno y rama y ahora fallan); **recuperado** (pasa tras una ejecución anterior fallida del mismo ámbito). Las ejecuciones canceladas MUST NOT notificar.

#### Scenario: Regresión desde CI

- **WHEN** la ejecución anterior de `checkout-web` en `staging`/`main` pasó "pays" y la nueva publicada desde CI lo falla
- **THEN** las reglas de regresión que coinciden envían un aviso que nombra "pays" y su mensaje de fallo

#### Scenario: Ejecución sin resultados

- **WHEN** una ejecución termina en `NO_RESULTS`
- **THEN** se notifica como ejecución fallida si el framework generó un reporte con 0 tests o con todos omitidos, y no se notifica si no hubo ningún reporte

#### Scenario: Un error en la notificación no afecta a la ejecución

- **WHEN** el webhook de Slack responde con error
- **THEN** la ejecución termina igual con su estado y el envío queda como fallido en el histórico

### Requirement: Tests inestables nuevos y caída de pass rate

El sistema SHALL detectar como **nuevo test inestable** un test que, contando esta ejecución, pasó y falló en sus últimas 10 ejecuciones del mismo ámbito y antes de ella no; y como **caída de pass rate** que el pass rate de ejecuciones de los últimos 7 días del proyecto queda por debajo del umbral de la regla cuando antes de esta ejecución estaba en o por encima. Ambos SHALL avisar solo al cruzar, no mientras la situación se mantiene.

#### Scenario: Cruce del umbral

- **WHEN** el pass rate del proyecto pasa de 82 % a 76 % con una regla de umbral 80 %
- **THEN** se envía un aviso de caída; la siguiente ejecución que lo deja en 74 % no envía otro

### Requirement: Contenido de los mensajes

Cada aviso SHALL incluir: proyecto, evento, estado, entorno, rama, commit y origen cuando existen, totales de tests, hasta 5 tests afectados con su mensaje de fallo y el enlace al reporte en Qualnexa (y al pipeline cuando existe). Slack SHALL recibir bloques con texto alternativo, Teams una tarjeta adaptativa y el email HTML y texto.

#### Scenario: Aviso de ejecución fallida en Slack

- **WHEN** falla una ejecución de `playwright-demo` publicada desde GitHub en `main`
- **THEN** Slack recibe un mensaje con el proyecto, "Failed", la rama `main`, el commit abreviado, los tests fallidos y un botón al reporte

### Requirement: Análisis de IA en los avisos

Una regla con "Incluir análisis de IA" SHALL enviar el aviso sin esperar a la IA y, cuando el triage de la ejecución termina, SHALL enviar a los mismos canales un segundo mensaje con el veredicto, la causa probable y la corrección sugerida. Si no hay proveedor de IA listo o el triage falla, MUST NOT enviarse el segundo mensaje y el histórico SHALL indicarlo.

#### Scenario: Triage completado

- **WHEN** una ejecución fallida dispara una regla con análisis de IA y el triage termina con veredicto "Test bug"
- **THEN** los canales reciben primero el aviso y después un mensaje con "Test bug" y la causa

### Requirement: Deduplicación y reintentos

El sistema MUST NOT enviar dos veces el mismo aviso (misma regla, canal, evento, proyecto, entorno, rama y mismo conjunto de tests afectados) en 6 horas; el aviso repetido SHALL registrarse como suprimido. Un envío que falla por red o error 5xx/429 SHALL reintentarse hasta 3 veces con espera creciente antes de quedar como fallido.

#### Scenario: Mismo fallo repetido

- **WHEN** el mismo test falla en dos ejecuciones seguidas del mismo ámbito con 10 minutos de diferencia
- **THEN** la regla de ejecución fallida avisa la primera vez y la segunda queda como suprimida en el histórico

### Requirement: Histórico de envíos

Un `ADMIN` SHALL ver en Settings los últimos envíos con fecha, regla, canal, evento, proyecto, ejecución (enlazada), estado (enviado, fallido, suprimido) y el error del proveedor cuando falló, filtrables por estado.

#### Scenario: Ver un fallo de envío

- **WHEN** un webhook de Teams fue eliminado y devuelve 404
- **THEN** el histórico muestra el envío como fallido con el código y mensaje del proveedor
