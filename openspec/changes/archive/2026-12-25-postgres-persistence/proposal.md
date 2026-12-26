# Proposal

## Why

Qualnexa debe poder usarse desde cualquier lugar con un navegador. Hoy los datos viven en un archivo SQLite dentro del equipo que ejecuta el backend, y un hosting sin disco persistente los perdería. Es la fase 1 de `docs/PLAN_NUBE.md`.

## What Changes

- La persistencia pasa a PostgreSQL. Con `DATABASE_URL` se usa un servidor (Neon); sin ella, un PostgreSQL embebido (PGlite) en `QUALNEXA_DATA_DIR`, sin instalar nada aparte.
- Todas las funciones de acceso a datos pasan a ser asíncronas, igual que quienes las llaman.
- La aplicación deja de usar SQLite. Un comando aparte trae una sola vez los datos de un `qualnexa.db` anterior, que queda intacto.
- Si la base deja de responder, la API contesta 503 y se recupera sola cuando vuelve.

## Capabilities

### New Capabilities

- `data-storage`: elección de base de datos, migraciones, importación de una instalación anterior y comportamiento ante fallos.

### Modified Capabilities

- `project-registry`: dónde se guardan los datos.

## Impact

- **Backend:** `infrastructure/persistence`, los 9 stores (80 funciones), servicios, rutas, analytics, agentes de IA y sus tests.
- **Dependencias nuevas:** `pg`, `@electric-sql/pglite` y `cross-spawn`; `oxlint` en desarrollo.
- **Sistemas:** macOS, Linux y Windows, sin instalar una base en ninguno.
- **API y frontend:** sin cambios de contrato, salvo la nueva respuesta 503, que la pantalla de entrada distingue de una sesión caducada.
- **Fuera de alcance:** archivos en la nube, separación por equipos y publicación (fases 2 a 4).
