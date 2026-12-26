# execution-history Specification

## Purpose

Definir cómo se consulta el histórico de ejecuciones de Qualnexa (por proyecto, por estado, en orden y por páginas) y cómo se presenta en la interfaz, a partir de las ejecuciones persistidas.

## Requirements

### Requirement: Listado de ejecuciones

El sistema SHALL exponer `GET /api/executions` con las ejecuciones guardadas, de la más reciente a la más antigua, filtrables por `projectId` y por uno o varios `status`. Cada entrada MUST incluir: `id`, proyecto, `status`, `trigger`, frameworks, entorno, selección, tests planificados, `createdAt`, `startedAt`, `finishedAt`, `durationMs`, `exitCode`, totales del resultado, `error` y número de artifacts. Las entradas MUST NOT incluir logs ni el detalle por test.

#### Scenario: Histórico de un proyecto

- **WHEN** el cliente pide `GET /api/executions?projectId=<id>`
- **THEN** recibe solo las ejecuciones de ese proyecto, la más reciente primero

#### Scenario: Filtro por estado

- **WHEN** el cliente pide `GET /api/executions?status=FAILED&status=ERROR`
- **THEN** recibe solo ejecuciones en `FAILED` o `ERROR`

#### Scenario: Ejecución en curso

- **WHEN** hay una ejecución `RUNNING`
- **THEN** aparece en el listado con su estado actual

#### Scenario: Parámetros inválidos

- **WHEN** `status` no es un estado válido o `limit` no es un entero entre 1 y 200
- **THEN** el sistema responde `400`

#### Scenario: Listado corto

- **WHEN** el cliente pide `GET /api/executions/jobs`
- **THEN** recibe las 50 más recientes, o las que indique `limit` (200 como máximo), con las mismas entradas que el histórico

### Requirement: Paginación del histórico

El listado SHALL devolver como máximo `limit` entradas (50 por defecto, 200 como máximo) y un cursor opaco `nextCursor` cuando haya más. Pedir el listado con ese cursor MUST devolver las entradas siguientes sin repetir ni saltar ninguna, aunque entre tanto se creen ejecuciones nuevas.

#### Scenario: Recorrer todas las páginas

- **WHEN** el cliente pide páginas sucesivas con `nextCursor` hasta que no venga
- **THEN** recibe cada ejecución exactamente una vez

#### Scenario: Ejecuciones nuevas durante la paginación

- **WHEN** se crea una ejecución mientras el cliente recorre páginas
- **THEN** las páginas siguientes no la repiten ni desplazan las entradas ya devueltas

### Requirement: Selección registrada en cada ejecución

Al crear una ejecución, el sistema SHALL guardar la selección del plan (todos los tests, contenedor, tests concretos o etiquetas con su modo de combinación) y el número de tests planificados, y MUST devolverlos en el listado y en `GET /api/executions/jobs/:id`. Las ejecuciones creadas antes de este cambio no tienen selección registrada.

#### Scenario: Ejecución por tag

- **WHEN** se ejecuta un plan con selección por tag `@smoke` que planifica 4 tests
- **THEN** la ejecución registra la selección `LABELS` con `@smoke` y 4 tests planificados

### Requirement: Histórico en la interfaz

La interfaz SHALL mostrar el histórico en la sección "History" del sidebar, con todas las ejecuciones de la más reciente a la más antigua, filtros por proyecto y estado, y carga de más entradas por páginas. Cada fila MUST mostrar proyecto, estado, qué se seleccionó, entorno, inicio, duración y los totales de resultado si los hay, y al pulsarla MUST abrir el detalle de la ejecución con sus logs. Los datos MUST venir de la API, sin valores simulados.

#### Scenario: Revisar una ejecución pasada

- **WHEN** el usuario abre "History" y pulsa una ejecución terminada
- **THEN** ve su estado, resultado y logs completos

#### Scenario: Filtrar el histórico

- **WHEN** el usuario filtra "History" por un proyecto y por los estados `FAILED` y `ERROR`
- **THEN** solo ve ejecuciones de ese proyecto en esos estados

#### Scenario: Sin ejecuciones

- **WHEN** no hay ejecuciones que cumplan los filtros
- **THEN** la sección lo indica en lugar de mostrar datos de ejemplo

### Requirement: Ejecuciones en el detalle de proyecto

El panel de ejecuciones del detalle de un proyecto SHALL mostrar en cada fila qué se seleccionó, y su filtro de estado MUST ofrecer y aplicar los estados canónicos de ejecución (`QUEUED`, `RUNNING`, `PASSED`, `FAILED`, `NO_RESULTS`, `ERROR`, `CANCELLED`, `TIMEOUT`).

#### Scenario: Filtrar ejecuciones fallidas del proyecto

- **WHEN** el usuario filtra el panel de ejecuciones del proyecto por `FAILED`
- **THEN** ve exactamente las ejecuciones de ese proyecto en estado `FAILED`

#### Scenario: Qué se ejecutó

- **WHEN** una ejecución del proyecto se lanzó por el tag `@smoke`
- **THEN** su fila indica `@smoke` como selección

### Requirement: Estado vigente en la sección Executions

La sección Executions SHALL reflejar el estado actual de las ejecuciones sin recargar la página: MUST actualizarse mientras haya ejecuciones activas o la sección esté abierta, incluidas las lanzadas fuera de esa pestaña.

#### Scenario: Ejecución que termina

- **WHEN** una ejecución mostrada como `RUNNING` termina
- **THEN** la sección la muestra terminada con su estado final en pocos segundos

#### Scenario: Ejecución lanzada por API

- **WHEN** con la sección Executions abierta se lanza una ejecución desde la API
- **THEN** aparece como activa sin recargar la página

### Requirement: Origen CI de una ejecución

Las ejecuciones publicadas desde CI SHALL mostrar en History, en Executions y en el detalle del reporte su proveedor de CI, rama, commit (abreviado) y entorno, con enlace al pipeline cuando se publicó, y el histórico SHALL poder filtrarse por rama y por entorno. Cuando la ejecución tiene URL de pipeline, el detalle SHALL ofrecer la acción "Re-run in CI", que abre ese pipeline en una pestaña nueva; Qualnexa MUST NOT intentar relanzar el pipeline por sí mismo.

#### Scenario: Filtrar por rama

- **WHEN** en History se filtra por la rama `main`
- **THEN** solo se listan ejecuciones publicadas con esa rama

#### Scenario: Enlace al pipeline

- **WHEN** se abre el reporte de una ejecución publicada con `pipelineUrl`
- **THEN** el detalle muestra la rama, el commit y un enlace a ese pipeline

#### Scenario: Re-run in CI

- **WHEN** en el detalle de una ejecución publicada con `pipelineUrl` se pulsa "Re-run in CI"
- **THEN** se abre el pipeline en una pestaña nueva

#### Scenario: Sin URL de pipeline

- **WHEN** la ejecución publicada no trae `pipelineUrl`
- **THEN** no se muestra "Re-run in CI"

### Requirement: Detalle de una ejecución por enlace directo

Abrir la URL del reporte de una ejecución (`#/reports/<id>`) SHALL mostrar su detalle aunque no esté entre las ejecuciones cargadas por la interfaz, pidiéndola al backend; solo SHALL mostrarse "no encontrada" cuando el backend confirma que no existe.

#### Scenario: Enlace a una ejecución antigua o recién publicada

- **WHEN** se abre `#/reports/<id>` de una ejecución publicada desde CI después de cargar la página
- **THEN** se muestra su detalle sin recargar

#### Scenario: Ejecución inexistente

- **WHEN** se abre `#/reports/<id>` con un id que no existe
- **THEN** se muestra que la ejecución no existe
