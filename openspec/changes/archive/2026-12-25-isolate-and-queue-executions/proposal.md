# Proposal

## Why

Las ejecuciones de un mismo proyecto se podían mezclar: los archivos de una anterior (capturas, reportes, pasos de Karate) aparecían en la siguiente, el mismo plan se podía lanzar dos veces por la API y no había límite de procesos simultáneos. Además, quedaban dos falsos verdes (todos los tests omitidos y un XML dañado ignorado en silencio), Settings mostraba valores fijos y los listados devolvían todos los tests de cada ejecución.

## What Changes

- Solo se recogen archivos creados o reescritos por la propia ejecución, también en artifacts, reporte nativo y pasos de Karate.
- Un plan se ejecuta una vez: repetir la petición devuelve la ejecución existente.
- Cola de ejecuciones: 2 simultáneas por defecto (`QUALNEXA_MAX_CONCURRENT_EXECUTIONS`) y nunca dos en la misma carpeta. Las que esperan siguen en `QUEUED` y se pueden cancelar.
- Todos los tests omitidos → `NO_RESULTS` (antes `PASSED`).
- Un XML de resultados dañado se nombra en el log y la ejecución no termina en verde.
- El resumen de Settings informa de los valores en vigor.
- **BREAKING** (menor): los listados de ejecuciones traen solo los totales; el detalle por test está en `GET /api/executions/jobs/:id`. `GET /api/executions/jobs` devuelve resúmenes, 50 por defecto y 200 como máximo.

## Capabilities

### New Capabilities

(ninguna)

### Modified Capabilities

- `execution-lifecycle`: planes de un solo uso, cola, cancelación en espera, aislamiento de archivos, tests omitidos y XML dañado.
- `ci-ingestion`: tests omitidos y XML dañado.
- `execution-history`: listados con totales.
- `notifications`: aviso cuando se omiten todos los tests.
- `workspace-settings`: valores en vigor.

## Impact

- Backend: `core/execution` (cola, límites, servicio), `results`, `core/ingestion`, rutas de ejecuciones y de Settings.
- Frontend: Settings → Execution muestra el límite; tipos de los listados.
- Sin migración: las ejecuciones guardadas conservan su estado.
