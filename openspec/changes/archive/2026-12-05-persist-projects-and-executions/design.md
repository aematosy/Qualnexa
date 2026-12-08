# Design

## Context

Hay tres stores en memoria con funciones síncronas, usadas desde rutas y desde `ExecutionService`:

- `core/project/project-store.ts`: `saveProject`, `listProjects`, `getProject`. Al re-registrar una ubicación borra el proyecto anterior y guarda el nuevo con otro `id`.
- `core/execution/execution-preferences-store.ts`: `getExecutionPreferences`, `saveExecutionPreferences`.
- `core/execution/execution-store.ts`: planes y jobs. `ExecutionService` llama a `saveExecutionJob` **por cada chunk** de stdout/stderr.

Los artifacts ya se copian a disco en `backend/.data/artifacts/<jobId>` (`config/artifacts-dir.ts`). Los uploads se extraen en el `tmpdir` del sistema. No hay framework de tests en el repo. El proyecto vive en un disco exFAT.

## Goals / Non-Goals

**Goals:**
- Persistir proyectos, preferencias y ejecuciones sin cambiar la API ni las firmas públicas de los stores, para tocar la menor superficie posible.
- Dejar el modelo listo para consultas de histórico y métricas (pasos 4 en adelante) sin implementarlas aún.

**Non-Goals:**
- Usuarios, sesiones y tokens de auth (siguen en memoria).
- Persistir planes de ejecución: son de vida corta; tras un reinicio el usuario vuelve a planificar (ya existe el mensaje "Prepare it again").
- Matar procesos huérfanos que sigan vivos tras una caída del backend.
- Mover los uploads fuera del `tmpdir`.
- Endpoints de listado o histórico y logs estructurados (pasos 3 y 4).

## Decisions

**1. SQLite incluido en Node.js (`node:sqlite`, `DatabaseSync`).**
Su API es síncrona, así que encaja con las firmas actuales de los stores y los llamadores no cambian. No añade dependencias ni binarios nativos.
- Descartado `better-sqlite3`: es un binario nativo por plataforma, y en este disco exFAT ya se rompió `bcrypt` por los archivos `._*`.
- Descartados los archivos JSON: no permiten consultar el histórico ni calcular métricas sin cargar todo, y requieren escrituras atómicas manuales.
- Descartado Postgres u otro servidor: infraestructura que el MVP no necesita (CLAUDE.md §24).
- Coste: en Node 25 imprime un `ExperimentalWarning` al arrancar. Se acepta y se documenta, y se exige Node ≥ 22.5 en `engines`.

**2. Esquema híbrido: columnas para consultar y JSON para el resto.**
- `projects(id PK, location UNIQUE, manifest JSON, created_at, updated_at)`
- `execution_preferences(project_id PK, data JSON, updated_at)`
- `executions(id PK, project_id, status, trigger, created_at, started_at, finished_at, data JSON)`, con índice `(project_id, created_at)` para el paso 4.

Los modelos de dominio siguen evolucionando (logs estructurados y resultados detallados están en el roadmap). Guardarlos como JSON evita una migración por cada campo nuevo, y las columnas cubren los filtros previsibles. La versión del esquema se controla con `PRAGMA user_version` y migraciones numeradas en código.

**3. Módulo de persistencia único en `infrastructure/persistence/database.ts`.**
- Abre la base en `<dataDir>/qualnexa.db`, aplica las migraciones y expone la conexión.
- Los tres stores conservan sus funciones públicas y pasan a leer y escribir en SQLite.
- La base se abre de forma explícita al arrancar (`openDatabase()` en `server.ts`) y no al importar un módulo, para controlar los errores y poder usar bases temporales en los tests.

**4. Directorio de datos configurable** (`config/data-dir.ts`).
- `QUALNEXA_DATA_DIR`, por defecto `backend/.data/`.
- `artifacts-dir.ts` pasa a depender de él para que base de datos y artifacts estén siempre juntos.
- `backend/.data/` se añade a `.gitignore`.

**5. Guardado de ejecuciones sin escribir por cada chunk.**
- El store mantiene en memoria las ejecuciones activas.
- `saveExecutionJob` escribe en disco siempre que cambia el estado.
- Una nueva función `appendExecutionOutput` actualiza la memoria y escribe en disco como máximo cada 2 segundos.
- El guardado final (estado terminal) escribe los logs completos.
- Las lecturas se sirven primero desde memoria, por lo que el polling sigue viendo logs al instante.

Descartado escribir en disco en cada chunk: con salidas verbosas de Maven son miles de escrituras por minuto.

**6. Recuperación al arrancar.** Antes de `listen`, `recoverInterruptedExecutions()` pasa a `ERROR` toda ejecución en `QUEUED` o `RUNNING`, con `finishedAt` y el mensaje "The backend stopped while this execution was running." y conservando los logs guardados.

**7. Identidad estable por ubicación.**
- `saveProject` busca por `location`. Si ya existe, conserva el `id` y actualiza el manifest.
- Las rutas de inspección y de upload devuelven el proyecto guardado y no el manifest recién inspeccionado, porque el frontend usa directamente lo que devuelve la API.
- Un upload siempre se extrae en un directorio temporal nuevo, así que cada upload es un proyecto nuevo. Es el comportamiento actual y se mantiene.

**8. Tests con `node:test`** ejecutados con `tsx --test` (sin dependencias nuevas) y un script `npm --prefix backend test`. Cubren los stores sobre una base temporal y la clasificación de estados existente. El E2E de reinicio se verifica contra el backend real.

## Risks / Trade-offs

- [`node:sqlite` es experimental y su API podría cambiar] → El acceso está aislado en `database.ts` y los stores. Fijar Node en `engines` y revisar al actualizar Node.
- [SQLite en exFAT: el modo WAL usa memoria compartida y es frágil en volúmenes no APFS] → Usar el journal por defecto (`DELETE`), suficiente para un solo proceso. macOS creará `._qualnexa.db` junto a la base; es inofensivo.
- [Con escrituras cada 2 s, una caída puede perder hasta ~2 s de logs] → Aceptable. Los cambios de estado se escriben siempre de inmediato.
- [Proyectos subidos como zip apuntan al `tmpdir`, que macOS limpia al reiniciar el equipo] → La ejecución terminará en `ERROR` (directorio inexistente), sin corromper datos. Mover los uploads al directorio de datos queda para otro change.
- [Procesos huérfanos: se lanzan en un grupo propio y pueden seguir vivos si el backend muere] → Fuera de alcance. Habría que guardar el `pid` en otro change.
- [Cambia la identidad al re-registrar: los clientes que esperaban un `id` nuevo] → El único cliente es el frontend, que usa el manifest devuelto; con la decisión 7 recibe el `id` conservado.

## Migration Plan

- No hay datos previos que migrar: todo estaba en memoria.
- El primer arranque crea `qualnexa.db` con el esquema v1.
- Rollback: volver al commit anterior. La base se ignora y puede borrarse sin afectar al código.
