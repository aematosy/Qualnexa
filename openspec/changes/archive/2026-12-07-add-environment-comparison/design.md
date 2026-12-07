# Design

## Context

- **Datos disponibles:**
  - cada ejecución guardada (`executions.data`, JSON) lleva su resultado normalizado con los tests (`catalogTestId` cuando están enlazados), su `environment` y, si vino de CI, el bloque `ci` (rama, proveedor);
  - desde la migración 4 hay columnas `branch` y `environment`, e índices por proyecto y fecha.
- **Analítica actual:** el Dashboard y Reports se calculan al leer (`core/analytics`) sobre `listExecutionsCreatedSince`, con las reglas de la spec `quality-analytics`: tasas sobre terminadas no canceladas, `null` sin datos, días locales del cliente.
- **Histórico por test:** `testHistory()` en `core/ai/agents/quality-data.ts` ya lo calcula para la IA (últimas 60 ejecuciones del proyecto, máximo 10 resultados). La identidad de test (`catalogTestId` o suite+nombre) está repetida en `reports-analytics.ts` (`testKey`) y en `quality-data.ts` (`sameTest`).
- **Causa de "Run not found":** `ReportDetailSection` busca la ejecución en `jobHistory`, que son las 500 más recientes cargadas al abrir la app, y no pide nada al backend si no la encuentra.

## Goals / Non-Goals

**Goals:**
- Responder "qué falla en B que no falla en A" para entornos y ramas, con datos reales y la misma identidad de test en local y CI.
- Un histórico por test reutilizable (pantalla, Dashboard, Compare, y la IA con la misma función).
- Sin tablas nuevas ni migración.

**Non-Goals:**
- Comparar más de dos valores a la vez, o entre proyectos distintos (A y B son del mismo proyecto o de todos).
- Comparar commits concretos (eso sería "regresión por commit"; posible ampliación).
- Alertas o notificaciones cuando aparece una regresión: fase 4.
- Herramienta nueva para Ask Qualnexa (la IA ya tiene `get_test_history`; se reaprovechará la función común).

## Decisions

### 1. Calcular al leer, con periodo acotado

**Decisión:** ambas consultas leen las ejecuciones creadas en el periodo con `listExecutionsCreatedSince` y filtran por proyecto en memoria, igual que el Dashboard. Periodos de 7, 14, 30 y 60 días para Compare; hasta 90 para el histórico de un test.

**Alternativa descartada:** una tabla `test_results` (una fila por test y ejecución) actualizada al guardar cada ejecución. Haría las consultas más baratas, pero duplica datos, necesita migración y relleno de históricos, y hoy los volúmenes (cientos de ejecuciones) se calculan en milisegundos. Se revisará si el Dashboard o Compare superan ~300 ms con datos reales.

### 2. Identidad de test única

**Decisión:** se extrae `testIdentity(projectId, test)` a `core/analytics/test-identity.ts`: `catalog:<catalogTestId>` si está enlazado, si no `name:<suite>␟<nombre>`. La usan Reports, Compare, el histórico y `quality-data.ts` (que pasa a delegar su `testHistory` en el nuevo módulo, manteniendo su firma y límites).

El API recibe el test como `testKey` (la identidad codificada) o como `catalogTestId` / `suite` + `name`. El frontend usa siempre `testKey`, que devuelven el Dashboard, Reports, Compare y el detalle del reporte.

### 3. Dimensión y valores

- **Entorno:** `job.environment`, o "sin entorno" (valor reservado `__none__`).
- **Rama:** `job.ci.branch`, o "sin rama" (`__none__`); las ejecuciones locales no tienen rama.
- **Ejecuciones que entran:** solo las terminadas (`PASSED`, `FAILED`, `ERROR`, `TIMEOUT`). Las `CANCELLED` se excluyen de tasas y veredictos.
- **Último resultado de un test en un lado:** el de la ejecución más reciente de ese lado en la que aparece.

### 4. Veredictos

**Decisión:** el veredicto se calcula sobre el último resultado de cada lado (`PASSED` y `FLAKY` cuentan como pasa; `FAILED` como falla; `SKIPPED` no cuenta como resultado) y sobre el historial del periodo, siguiendo el orden de la spec. "Más lento" usa la mediana de duraciones con resultado pasado en cada lado (umbral ≥1,5× y ≥500 ms) para que un único valor atípico no lo dispare.

**Orden de gravedad:** Regresión, Falla en ambos, Inestable, Más lento, Solo en B, Mejora, Solo en A, Sin cambios. Los tests Sin cambios solo se devuelven con `includeUnchanged=true`; la respuesta trae siempre los contadores.

### 5. API

- `GET /api/analytics/comparison?dimension=environment|branch&days=7|14|30|60&projectId?&a?&b?&includeUnchanged?&tzOffsetMinutes`
  - Sin `a`/`b`: `{ dimension, values: [{ value, label, executions, passRate, avgDurationMs, lastStatus, lastAt, lastExecutionId, daily: [{ date, passRate }] }] }`.
  - Con `a` y `b` (distintos, 400 si son iguales): además `comparison: { a: SideKpis, b: SideKpis, delta: { passRate, avgDurationMs }, counts: Record<Verdict, number>, tests: ComparedTest[] }`.
    - `ComparedTest`: `testKey`, `projectId`, `projectName`, nombre, suite, veredicto y por lado `{ lastStatus, lastAt, lastExecutionId, runs, passRate, medianDurationMs, lastFailureMessage }`.
- `GET /api/analytics/test-history?projectId&testKey&days=30`
  - Respuesta: `{ test: { name, suite, catalogTestId }, entries: [...], stats: {...}, byEnvironment: [...], byBranch: [...], failureGroups: [{ signature, message, count, lastAt }] }`.
  - Las firmas de fallo reutilizan `failureSignature` de Reports.
- **Validación:** ambos con zod; pertenecen a la API protegida (sesión de cualquier rol).

### 6. Estadísticas del histórico

- **Flip rate:** cambios de resultado (pasa ↔ falla, sin contar `SKIPPED`) dividido entre el número de transiciones.
- **Racha actual:** cuántos resultados consecutivos, desde el más reciente, tienen el mismo resultado.
- **p95:** sobre las duraciones conocidas, con el método del rango más cercano.
- **Pass rate:** (pasados + flaky) / (pasados + flaky + fallados); `null` si no hay datos.

### 7. Frontend

- **Sección `Compare`** (icono `GitCompareArrows`) bajo "Quality" en la barra lateral:
  - controles en una fila: dimensión (segmentado), proyecto, periodo;
  - tabla de valores con mini-barras de pass rate diario;
  - selectores A → B que se rellenan al pulsar dos filas o desde desplegables;
  - KPIs enfrentados con su diferencia (color solo para el signo, siempre con texto);
  - tabla de tests con chips de veredicto filtrables.
- **`TestHistoryPanel`:** panel lateral deslizante, reutilizable, con:
  - KPIs (pass rate, flip rate, racha, p95);
  - una tira de estados (un cuadro por ejecución, tooltip con fecha, rama y entorno);
  - desglose por entorno y rama, fallos agrupados y la lista de ejecuciones con enlace al reporte.
- **Accesos al histórico:** botón "History" en cada test del detalle del reporte, clic en los tests de los paneles del Dashboard y clic en las filas de Compare.
- **Gráficos y colores:** SVG propios como en el Dashboard; colores de estado reservados (`--status-*`) siempre con etiqueta.

### 8. "Run not found"

**Decisión:** `ReportDetailSection` recibe el id. Si no está en `jobHistory`, pide `GET /api/executions/jobs/:id`:
- mientras carga, muestra un estado de carga;
- con 404, muestra "Run not found";
- si la encuentra, la añade a `jobHistory` para que el resto de la app la vea.

Lo mismo al cambiar el hash con la app abierta.

## Risks / Trade-offs

- **Coste de lectura con muchos datos:** parsear el JSON de todas las ejecuciones de 60-90 días en cada consulta. *Mitigación:* filtro por `project_id` en SQL cuando hay proyecto, y periodo acotado. Se mide en el E2E y se documenta; la tabla `test_results` queda como paso siguiente si hiciera falta.
- **Tests sin enlace al catálogo:** se identifican por suite+nombre, así que un mismo test con nombres de suite distintos en local y CI (p. ej. JUnit de Playwright vs. reporter JSON) aparece como dos tests si no está enlazado. Se documenta; con catálogo no ocurre.
- **Entornos con nombres distintos** (`staging` vs `stg`): se tratan como valores distintos; no se normalizan.
