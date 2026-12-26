## MODIFIED Requirements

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
