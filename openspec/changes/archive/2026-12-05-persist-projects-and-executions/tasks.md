# Tasks

## 1. Base de persistencia

- [x] 1.1 Añadir `config/data-dir.ts` (`QUALNEXA_DATA_DIR`, por defecto `backend/.data/`), hacer que `config/artifacts-dir.ts` dependa de él, añadir `backend/.data/` a `.gitignore` y documentar la variable en `backend/.env.example`; verificar con `git check-ignore backend/.data/x`
- [x] 1.2 Crear `infrastructure/persistence/database.ts` con `openDatabase(path)` (`node:sqlite`, journal `DELETE`), migraciones por `PRAGMA user_version` y el esquema v1 (`projects`, `execution_preferences`, `executions` + índice `(project_id, created_at)`); fijar `engines.node >= 22.5` en `backend/package.json`
- [x] 1.3 Añadir el script `test` (`tsx --test`) a `backend/package.json` y un test que abra una base temporal, compruebe las tablas y que reabrirla no repite migraciones; verificar con `npm --prefix backend test`

## 2. Proyectos y preferencias

- [x] 2.1 Reimplementar `project-store.ts` sobre SQLite conservando sus funciones públicas; `saveProject` conserva el `id` si la `location` ya existe y devuelve el proyecto guardado; test: guardar, re-guardar la misma ubicación (mismo `id`, manifest nuevo), listar y leer tras reabrir la base
- [x] 2.2 Hacer que `project-routes.ts` y `upload-routes.ts` devuelvan el proyecto guardado; verificar con typecheck y con dos `POST /api/projects/inspect` sobre la misma ruta que devuelven el mismo `id`
- [x] 2.3 Reimplementar `execution-preferences-store.ts` sobre SQLite; test: guardar Custom Command y `jdkPath` y leerlos tras reabrir la base

## 3. Ejecuciones

- [x] 3.1 Reimplementar en `execution-store.ts` los jobs sobre SQLite con caché en memoria de las ejecuciones activas (los planes siguen en memoria); `saveExecutionJob` escribe en disco de inmediato; test: una ejecución terminada se lee igual tras reabrir la base
- [x] 3.2 Añadir `appendExecutionOutput` (memoria al instante, disco como máximo cada 2 s) y usarla en `ExecutionService` en lugar de `saveExecutionJob` por chunk; test: varios chunks seguidos se leen al instante y escriben en disco a lo sumo una vez por intervalo
- [x] 3.3 Implementar `recoverInterruptedExecutions()` (QUEUED/RUNNING → ERROR con `finishedAt`, mensaje y logs conservados; estados finales intactos); test con ejecuciones en cada estado

## 4. Arranque del backend

- [x] 4.1 En `server.ts`, abrir la base y ejecutar la recuperación antes de registrar rutas y de `listen`; si falla, registrar la ruta y la causa y terminar con código distinto de 0; verificar arrancando con `QUALNEXA_DATA_DIR` apuntando a una ruta no escribible
- [x] 4.2 Añadir al test la clasificación de estados existente (`resolveProcessOutcome`) para que quede cubierta por `npm --prefix backend test`

## 5. Verificación de integración

- [x] 5.1 E2E contra el backend real con un `QUALNEXA_DATA_DIR` temporal: registrar un proyecto, configurar un Custom Command, ejecutar hasta un estado final con artifacts, reiniciar el backend y comprobar proyecto, preferencias, ejecución (estado, logs, resultado) y descarga de artifacts
- [x] 5.2 E2E de interrupción: lanzar una ejecución larga, matar el backend, reiniciar y comprobar que la ejecución está en `ERROR` con los logs guardados
- [x] 5.3 Repetir el E2E de estados (8 casos) y el de selección de JDK (7 casos), y ejecutar `npm --prefix backend run typecheck`, `npm --prefix frontend run build` y `npx openspec validate --all --strict`

## Workflow follow-up

- Archivar el change (`openspec-archive-change`) y actualizar `CONTEXTO.md` (roadmap paso 2, limitaciones, bitácora 0.3.0).
