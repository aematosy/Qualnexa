# Proposal

## Why

La prueba E2E completa (Karate, Serenity, Playwright, Pytest, configuraciones y UI) encontró tres defectos:

1. Karate con selección "todo" lanzaba `mvn test` sin filtro: corrían todos los runners del proyecto (`AllKarateTest`, `ApiKarateTest`, `UiKarateTest`, `MockKarateTest`, `ParallelKarateTest`) y cada scenario se ejecutaba varias veces (40 resultados para 28 planificados).
2. Los ejemplos de Scenario Outline de Karate (`[1.2:14] …`, la línea de la fila de Examples) no se enlazaban con su scenario del catálogo.
3. La sección Executions mostraba como `RUNNING` ejecuciones ya terminadas y no veía las lanzadas desde fuera (API, CI, otra pestaña): la lista de jobs solo se cargaba al arrancar.

## What Changes

- Karate ejecuta cada selección en un solo runner: el más específico que cubre todos los features seleccionados (para "todo", p. ej. `AllKarateTest`); si ninguno los cubre, uno por carpeta. La selección "todo" también pasa por la estrategia del framework.
- El linker de Karate asigna los ejemplos de un outline al scenario declarado por encima de su fila de Examples.
- El frontend refresca la lista de ejecuciones al cerrar el diálogo de una ejecución, cada 3 s mientras haya ejecuciones activas, cada 5 s con la sección Executions abierta y al entrar en Executions o Reports (sin estado de carga en los refrescos de fondo).
- Prueba E2E versionada en `e2e/full_e2e.py` (64 comprobaciones).

## Capabilities

### New Capabilities

(ninguna)

### Modified Capabilities

- `framework-execution`: "Selección exacta de tests" añade el escenario de Karate con varios runners.
- `execution-lifecycle`: "Enlace de resultados con el catálogo" añade el escenario de ejemplos de outline.
- `execution-history`: nuevo requisito "Estado vigente en la sección Executions".

## Impact

- Backend: `karate-runner-discovery.ts` (`findCoveringRunner`), `karate-selection-strategy.ts`, providers de Maven y Gradle, `karate-result-linker.ts` y sus tests.
- Frontend: `App.tsx` (refresco de jobs).
- Nuevo `e2e/` con script y README.
