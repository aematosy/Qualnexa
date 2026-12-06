# Design

## Context

Ver proposal.md - Why. Las ejecuciones viven en SQLite (`executions`: columnas `status`, `created_at`, `started_at`, `finished_at` y el JSON completo en `data`); las activas además en memoria. El frontend ya tiene `MetricCard`, `JobStatusPill`, `formatDuration`/`describeSelection` y tokens de tema claro/oscuro, y no usa librerías de gráficos.

## Goals / Non-Goals

**Goals:**
- Un único endpoint que devuelva todo lo que el Dashboard necesita, calculado en el backend con datos reales.
- Dashboard vivo (refresco, actividad en curso), útil (dónde mirar primero) y coherente con el resto de la UI en claro y oscuro.

**Non-Goals:**
- Métricas por usuario, por entorno o por rama; exportación; alertas.
- Tablas de agregados o caché: con el volumen local actual, leer el JSON de las ejecuciones del periodo (máximo 2 × 30 días) es suficiente.

## Decisions

1. **Cálculo puro en `core/analytics/dashboard-analytics.ts`** (`buildDashboard(executions, projects, options)`) separado de la lectura (`listExecutionsCreatedSince` en `execution-store.ts`, que sirve las activas desde memoria). Testeable sin base de datos. Alternativa: SQL con `json_extract`; más difícil de mantener para los tests por resultado.
2. **Fecha de referencia = `created_at`** (siempre presente) y día local con `tzOffsetMinutes` del cliente (`Date.getTimezoneOffset()`), para que "hoy" coincida con lo que ve el usuario.
3. **Tasas sobre ejecuciones terminadas no canceladas** (`PASSED`+`FAILED`+`ERROR`+`TIMEOUT`); las canceladas se cuentan aparte. `null` cuando el denominador es 0 (no inventar 0 %).
4. **Identidad de test** = `projectId + catalogTestId` si existe; si no, `projectId + suite + nombre`. Inestable = algún `FLAKY` o al menos un pasado y un fallido en el periodo.
5. **Gráficos SVG propios** (columnas apiladas, donut, sparklines, barras de tasa) siguiendo las pautas de visualización: columnas ≤ 24 px con extremo redondeado de 4 px y separación de 2 px, leyenda siempre presente, tooltip por columna, rejilla recesiva, colores de estado reservados (verde/rojo/naranja/gris del tema) siempre con etiqueta. Sin dependencias nuevas.
6. **Componentes en `components/dashboard/`** para no seguir engordando `App.tsx`; `DashboardSection` en `App.tsx` solo los compone y recibe los callbacks de navegación existentes (proyecto, reporte, ejecución).
7. **Refresco**: cada 5 s si hay ejecuciones activas, cada 30 s si no, y al terminar una ejecución (`historyRefreshKey`).

## Risks / Trade-offs

- [Muchas ejecuciones con resultados grandes] → periodo máximo 30 días; si crece, añadir agregados persistidos en otro change.
- [Ejecuciones sin `catalogTestId` (anteriores a 0.9.0)] → se agrupan por suite + nombre; pueden aparecer separadas de las nuevas del mismo test.
