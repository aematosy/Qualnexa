# Design

## Context

Ver proposal.md - Why. `parseJunitXmlResults` ya construye `tests[]` y `failures[]` (con categoría por heurística y pasos nativos de Karate). `ExecutionService` lo llama al terminar el proceso y guarda el resultado dentro del JSON de la ejecución. El plan conserva `selectedTests` (id de catálogo, nombre, contenedor, ruta, línea, etiquetas ya unidas con las del contenedor), que es exactamente lo que se pidió ejecutar.

Formatos observados en ejecuciones reales:

| Framework | `classname` / suite | `name` | Id de catálogo |
|---|---|---|---|
| Pytest | `tests.test_cart` o `tests.test_cart.TestCart` | `test_x` o `test_x[p0-3]` | `tests/test_cart.py[::TestCart]::test_x` |
| Playwright | `checkout.spec.ts` (relativo a `testDir`) | `checkout › computes shipping @smoke` | `tests/checkout.spec.ts:<línea>` |
| Karate | `[features/api/create-booking] <feature>` | `[1:9] <scenario>` | `src/test/resources/features/api/create-booking.feature:9` |
| Cucumber/Serenity | título de la feature | título del scenario | `<ruta>.feature:<línea>` |

## Goals / Non-Goals

**Goals:**
- Enlace exacto en los casos habituales de los cuatro frameworks soportados y ausencia de enlace (no un enlace erróneo) cuando hay duda.
- Mensajes y stacktraces legibles.

**Non-Goals:**
- Reejecutar fallidos (trigger `RETRY`), vistas de histórico por test o métricas nuevas: changes posteriores que usarán `catalogTestId`.
- Migrar ejecuciones antiguas.
- Cambiar la categorización heurística de fallos.

## Decisions

1. **Contrato `TestResultLinker` en `core/execution/contracts.ts`** con `frameworkIds` y `link(result, candidates): SelectedTest | undefined`. `ExecutionService` recibe la lista como cuarto argumento opcional del constructor y, tras parsear, prueba los linkers de los frameworks del proyecto en orden; el primero que devuelve un candidato gana. Alternativa descartada: añadir un método a `FrameworkAdapter`, que pertenece a la inspección y no está disponible en el servicio de ejecución.
2. **Implementaciones en `backend/src/results/catalog-links/`** (una por framework, con tests): son interpretación de resultados, la capa de "Result Parsers" de CLAUDE.md §17.
   - Pytest: `classname` con puntos → ruta `.py` (si el último segmento empieza por mayúscula y existe ese candidato, es la clase), nombre sin `[...]` → node id; igualdad exacta con el id del candidato.
   - Playwright: candidatos cuya ruta termina en `/<classname>` (o es igual) y cuyo nombre es el último segmento de `name` separado por ` › `; único o nada.
   - Karate: ruta entre corchetes del suite + línea de `[n:línea]` → candidato con ruta terminada en `<ruta>.feature` y misma línea.
   - Cucumber/Serenity: candidatos con el mismo nombre de scenario cuyo contenedor tiene por nombre el `classname`; si no hay, por nombre único entre todos los candidatos.
3. **Candidatos = `plan.selectedTests`**, no el catálogo completo: el enlace solo puede apuntar a lo que se planificó y la búsqueda es más pequeña y menos ambigua.
4. **Etiquetas**: si hay enlace, `tags` = etiquetas del candidato unidas a las que ya trajera el resultado (Karate). Sin enlace se conservan las propias.
5. **Entidades**: activar `htmlEntities: true` en `XMLParser` (fast-xml-parser 5.x decodifica `&lt;` por defecto pero no las referencias numéricas como `&#10;`). Alternativa: decodificar a mano después; más código para lo mismo.
6. **Sin migración**: `catalogTestId` es opcional en el modelo y en el frontend.

## Risks / Trade-offs

- [Formatos de JUnit distintos según versión o configuración del framework] → sin enlace, nunca enlace erróneo; tests unitarios con los formatos observados y E2E con los proyectos reales.
- [Serenity con runner JUnit 4 puede usar el nombre del runner como `classname`] → la regla de nombre único entre candidatos lo cubre cuando no hay títulos repetidos.
- [Pytest con `classname` ambiguo entre paquete y clase] → se prueba primero la interpretación con clase y después sin ella, y solo se acepta si existe el candidato exacto.
