# Proposal

## Why

Hoy proyectos, preferencias de ejecución y ejecuciones viven solo en memoria: al reiniciar el backend se pierde todo, así que no hay histórico, no se pueden calcular métricas reales y el E2E (Project → Execute → resultado → **persistencia**) no se cumple. Es el paso 2 del roadmap y la base de los siguientes (logs con timestamps, listado de ejecuciones, métricas).

## What Changes

- Proyectos registrados, preferencias de ejecución (Custom Command, JDK fijada) y ejecuciones se guardan en disco y sobreviven a reinicios del backend.
- Una ejecución se guarda en cada cambio de estado y sus logs se guardan periódicamente mientras corre y completos al terminar.
- Al arrancar, las ejecuciones que quedaron en `QUEUED` o `RUNNING` (el backend se cayó o reinició a mitad) pasan a `ERROR` con un mensaje que lo explica, en lugar de quedar colgadas para siempre.
- **BREAKING (comportamiento):** volver a registrar un proyecto con la misma ubicación conserva su `id` y actualiza su manifest. Hoy genera un `id` nuevo, lo que dejaría huérfanos su histórico y sus preferencias.
- La ubicación de los datos es configurable (`QUALNEXA_DATA_DIR`, por defecto `backend/.data/`) y queda excluida de git.
- Fuera de alcance: usuarios y sesiones de auth, planes de ejecución (siguen en memoria y de vida corta), listado/histórico por API (paso 4), logs estructurados (paso 3).

## Capabilities

### New Capabilities

- `project-registry`: registro de proyectos (identidad estable por ubicación) y persistencia de proyectos y de sus preferencias de ejecución.

### Modified Capabilities

- `execution-lifecycle`: las ejecuciones (estado, logs, resultado, artifacts) persisten entre reinicios, y las ejecuciones interrumpidas por un reinicio terminan en `ERROR`.

## Impact

- Backend: `core/project/project-store.ts`, `core/execution/execution-store.ts`, `core/execution/execution-preferences-store.ts` (mismas funciones públicas, nueva implementación), `core/execution/execution-service.ts` (frecuencia de guardado de logs), `server.ts` (inicialización y recuperación al arrancar), `config/` (directorio de datos).
- Dependencias: ninguna nueva (se usa SQLite incluido en Node.js; ver `design.md`).
- Repo: `.gitignore` añade `backend/.data/`.
- Sin cambios de API ni de frontend.
