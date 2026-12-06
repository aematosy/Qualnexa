# Design

## Context

- `NodeProcessExecutor` entrega la salida en chunks arbitrarios (`{stream, text}`), que pueden partir líneas o juntar varias.
- `ExecutionService` los pasa a `appendExecutionOutput` (`execution-store.ts`), que concatena en `job.stdout`/`job.stderr` y escribe el JSON completo de la ejecución como máximo cada 2 s.
- El executor también acumula toda la salida en `ProcessResult.stdout/stderr`, y el servicio la copia al job final.
- El frontend (`ExecutionJobDialog`) hace polling del job cada 1,2 s y pinta los dos strings.
- La base está en el esquema v1 (`PRAGMA user_version = 1`).

## Goals / Non-Goals

**Goals:**
- Que el log sea la fuente de verdad de lo que pasó en la ejecución, ordenado y con hora.
- Que el coste de cada poll dependa de lo nuevo y no del tamaño total del log.

**Non-Goals:**
- SSE o WebSockets: el polling incremental basta (CLAUDE.md §11).
- Búsqueda, filtros o descarga del log como archivo.
- Detectar y enmascarar secretos que el propio proceso imprima.
- Niveles de log (info/warn) dentro de stdout.

## Decisions

**1. Tabla propia `execution_logs`.** Columnas: `execution_id`, `seq`, `timestamp`, `stream`, `text`, con `PRIMARY KEY (execution_id, seq)` y `WITHOUT ROWID`.
- Permite leer "lo posterior a `seq`" con un rango sobre la clave primaria y escribir por lotes.
- Descartado guardar el array de entradas dentro del JSON de la ejecución: habría que reescribirlo entero cada 2 s y cargarlo entero en cada poll.

**2. Separador de líneas por stream** (`log-line-splitter.ts`, función pura).
- Mantiene un buffer parcial por stream y emite una entrada por línea completa (`\n`, quitando `\r`).
- Al terminar el proceso vacía lo pendiente.
- Las líneas de más de 16 KB se dividen.
- El timestamp es el del momento en que Qualnexa recibe el chunk que completa la línea.
- `seq` lo asigna el store al aceptar la entrada, así que el orden entre streams es el de llegada.

**3. Store de logs** (`execution-log-store.ts`).
- `appendLogEntries(executionId, entries)` asigna `seq`, guarda las entradas en un buffer pendiente en memoria y las vuelca en una transacción como máximo cada 2 s, con un volcado final programado como ya hace `appendExecutionOutput`.
- `flushLogs(executionId)` es síncrono y se llama en cada cambio de estado, de modo que un estado final nunca queda escrito sin su log completo.
- `readLogEntries(executionId, after, limit)` lee de la base y añade del buffer pendiente lo que aún no se ha escrito.
- Contador por ejecución: al llegar a 200.000 entradas, añade la entrada `system` de truncado e ignora el resto.

**4. `ExecutionJob` deja de tener `stdout`/`stderr`.**
- `appendExecutionOutput` desaparece; el servicio usa el separador y el store de logs.
- El executor deja de acumular la salida: `ProcessResult` pierde `stdout`/`stderr`, porque nadie más los usa y retenerlos duplica en memoria todo el log.
- El JSON del job se reescribe solo en los cambios de estado.

**5. Mensajes `system` desde `ExecutionService`**, que es quien conoce cada hito.
- El servicio emite uno por hito con textos fijos en inglés, como el resto de mensajes del backend. Por ejemplo: `Queued (trigger MANUAL)`, `Command: <executable> <args>`, `Working directory: <dir>`, `Java: <javaHome>`, `Process started`, `Cancellation requested`, `Timeout reached after …`, `Process exited with code N`, `Results: 3 tests, 2 passed, 1 failed, 0 skipped (junit-xml)` y `Finished: FAILED — <error>`.
- El comando y los argumentos ya se exponen hoy en `job.command`.
- Las variables de entorno nunca se imprimen, solo se aplican.

**6. Migración v2.**
- Crea `execution_logs`.
- Por cada ejecución con `stdout`/`stderr` en su JSON, divide el texto en entradas (primero stdout y después stderr, porque el orden real entre ambos no se conoce) con timestamp igual a `startedAt` o `created_at`, y los quita del JSON.
- Todo va en la misma transacción que la migración.

**7. Endpoint de logs** en `execution-routes.ts`.
- Valida `after` (entero ≥ 0) y `limit` (1–5000) con zod.
- Respuesta: `{ executionId, entries, lastSeq, hasMore, finished }`. `lastSeq` es el `after` recibido si no hay entradas nuevas, para que el cliente siempre pueda reenviarlo.

**8. Frontend.**
- El polling cada 1,2 s pide el job (ya sin logs) y `logs?after=<lastSeq>`, y acumula las entradas en estado local.
- Mientras `hasMore` sea verdadero, pide la siguiente página sin esperar al próximo ciclo.
- Al ver la ejecución terminada, pide hasta `hasMore = false` y deja de hacer polling.
- Cada línea muestra la hora (`HH:mm:ss`): stderr en rojo, `system` en azul y stdout en el color actual.
- El autoscroll solo se aplica si el usuario ya estaba al final del log.

## Risks / Trade-offs

- [Cambio de API: `GET job` sin `stdout`/`stderr`] → El frontend es el único cliente y se actualiza en el mismo cambio.
- [Entre volcados, hasta ~2 s de log solo están en memoria] → Igual que hoy. Un cambio de estado vuelca de inmediato.
- [El orden stdout/stderr de las ejecuciones migradas no es el real] → No hay forma de reconstruirlo y solo afecta a datos de antes de esta versión.
- [200.000 líneas pueden ocupar decenas de MB por ejecución] → Aceptable para el MVP. Una política de retención por antigüedad queda para cuando haya histórico real.
- [Muchas entradas pequeñas en SQLite] → Se escriben por lotes en una transacción y se leen por rango de clave primaria.

## Migration Plan

- La migración v2 se aplica sola al arrancar, dentro de una transacción. Si falla, el backend no arranca (comportamiento ya especificado) y la base queda en v1.
- Rollback: volver al commit anterior también exige restaurar la base o borrarla, porque v1 no conoce la tabla nueva ni el JSON sin logs. Conviene copiar `qualnexa.db` antes de arrancar la versión nueva si hay datos que importen.
