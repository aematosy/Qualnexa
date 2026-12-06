# Tasks

## 1. Modelo y almacenamiento de logs

- [x] 1.1 Definir en `core/execution/model.ts` el tipo de entrada de log (`seq`, `timestamp`, `stream`: `stdout` | `stderr` | `system`, `text`) y quitar `stdout`/`stderr` de `ExecutionJob`; verificar con typecheck (los errores restantes guían las tareas siguientes)
- [x] 1.2 Crear `core/execution/log-line-splitter.ts` (buffer parcial por stream, `\r\n`, vaciado final, división a 16 KB) con tests de chunks que parten líneas, varias líneas por chunk, texto final sin salto y línea gigante; verificar con `npm --prefix backend test`
- [x] 1.3 Añadir la migración v2 en `database.ts` (tabla `execution_logs` `WITHOUT ROWID`, conversión de `stdout`/`stderr` existentes a entradas y limpieza del JSON) con un test que cree datos v1, reabra la base y compruebe entradas y JSON
- [x] 1.4 Crear `core/execution/execution-log-store.ts` (`appendLogEntries` con `seq`, volcado cada ≤2 s más volcado final programado, `flushLogs`, `readLogEntries(after, limit)` que incluye lo pendiente y truncado a 200.000 entradas con entrada `system`) con tests de lectura inmediata, volcado por intervalo, lectura tras reabrir, paginación y truncado

## 2. Ejecución

- [x] 2.1 Quitar de `execution-store.ts` `appendExecutionOutput` y la escritura de logs en el JSON del job, conservando el resto del comportamiento y llamando a `flushLogs` en cada cambio de estado; adaptar sus tests y verificar con `npm --prefix backend test`
- [x] 2.2 Quitar la acumulación de `stdout`/`stderr` de `NodeProcessExecutor` y de `ProcessResult`, y usar en `ExecutionService` el separador y el store de logs; verificar con typecheck
- [x] 2.3 Emitir desde `ExecutionService` las entradas `system` de cada hito (cola, comando, directorio, Java, inicio, cancelación, timeout, código de salida, resultados, estado final con causa) sin valores de variables de entorno; incluir también la entrada de cierre en `recoverInterruptedExecutions`

## 3. API

- [x] 3.1 Añadir `GET /api/executions/jobs/:id/logs?after=&limit=` con validación zod (400/404) y respuesta `{ executionId, entries, lastSeq, hasMore, finished }`; verificar con el E2E del grupo 5

## 4. Frontend

- [x] 4.1 Actualizar `types/execution-job.ts` (sin `stdout`/`stderr`, tipos de entrada y de respuesta de logs) y `ExecutionJobDialog.tsx` (polling incremental con `after`, paginación mientras `hasMore`, parada al terminar, hora por línea, colores por stream, autoscroll solo si estaba al final); verificar con `npm --prefix frontend run build`
- [x] 4.2 Verificar el diálogo en el navegador con una ejecución real (logs que aparecen en vivo con hora y colores, entradas `system`, estado final), con el backend en un `QUALNEXA_DATA_DIR` temporal

## 5. Verificación de integración

- [x] 5.1 E2E contra el backend real: Custom Command que intercala stdout/stderr con pausas y deja una línea sin salto final; leer incrementalmente con `after` comprobando orden, timestamps crecientes, streams y entradas `system`; comprobar que `GET job` no trae logs; comprobar 400/404; reiniciar y releer el log completo
- [x] 5.2 E2E de migración: arrancar sobre una base v1 con ejecuciones que tienen `stdout`/`stderr` (copia generada con el commit anterior) y comprobar que sus logs se leen por el endpoint nuevo
- [x] 5.3 E2E de truncado y de un proceso inexistente (entrada `system` final `ERROR`), y repetir los E2E de estados (8), JDK (7) y persistencia (15) adaptados al endpoint nuevo; ejecutar `npm --prefix backend run typecheck`, `npm --prefix backend test`, `npm --prefix frontend run build` y `npx openspec validate --all --strict`

## Workflow follow-up

- Archivar el change y actualizar `CONTEXTO.md` (roadmap paso 3, bitácora 0.4.0).
