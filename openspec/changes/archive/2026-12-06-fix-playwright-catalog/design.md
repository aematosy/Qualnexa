# Design

## Context

Ver proposal.md - Why. Hoy `PlaywrightFrameworkAdapter.discoverTests` usa dos expresiones regulares sobre el archivo completo: una para `test(.\w+)?("título"` (que también captura `test.describe` y `test.step`) y otra para cualquier `@palabra` (que también captura `@playwright/test`). Esas etiquetas de archivo se guardan en el contenedor y `execution-planner.flattenTests` las une a las de cada test, por lo que todos los tests del spec "tienen" todas las etiquetas al planificar. La ejecución por etiqueta sí es exacta porque usa `--grep`, que Playwright (≥ 1.42) aplica sobre el título completo (describes incluidos) y sobre los tags declarados con `{ tag }`.

El catálogo de Pytest ya resolvió un problema similar con un parser ligero y testeable (`pytest-test-parser.ts`), sin ejecutar el framework.

## Goals / Non-Goals

**Goals:**
- Conteo de tests y de tests planificados por etiqueta igual al que Playwright ejecuta en los casos habituales (títulos literales, `test.describe` anidados, `{ tag }` con texto o lista).
- Selección de un test concreto sin ambigüedad por título.

**Non-Goals:**
- Tests generados dinámicamente (bucles, títulos con `${}` calculados) o fixtures renombradas (`const it = test.extend(...)`): se registran si la llamada es literal `test(...)`; si no, no se ven. Se documenta como limitación.
- Ejecutar `playwright test --list` para descubrir tests (requiere dependencias instaladas y tarda); se puede valorar más adelante.
- Cambios en el frontend: ya muestra las etiquetas tal como vienen del catálogo.

## Decisions

1. **Parser propio y ligero en `playwright-test-parser.ts`** (`parsePlaywrightFile(content, relativePath)`), en lugar de regex sobre el archivo o el compilador de TypeScript. Recorre el código una vez ignorando comentarios y literales (`'…'`, `"…"`, `` `…` ``), detecta las llamadas `test`/`test.only|skip|fixme|fail` y `test.describe` (con sus variantes `.only|skip|fixme|serial|parallel` y `.configure` excluido), lee el título literal y la opción `tag` del segundo argumento, y localiza el cuerpo del callback por emparejamiento de llaves para saber qué tests contiene cada describe. Alternativas: el compilador de TypeScript (dependencia de runtime pesada solo para esto) o `playwright test --list --reporter=json` (necesita `node_modules` y lanzar un proceso al inspeccionar).
2. **Identificador `ruta:línea`** con la línea de la llamada `test(`. Es estable al añadir tests en otros archivos y coincide con el filtro nativo `playwright test ruta:línea`. Alternativa descartada: mantener `ruta:índice`, que cambia al insertar un test y no sirve para ejecutar.
3. **Selección `TESTS` por ubicación**: el recipe pasa `ruta:línea` de cada test elegido y deja de usar `--grep` por nombre. Si un test seleccionado no tiene línea (catálogo antiguo aún sin re-inspeccionar), se mantiene el comportamiento anterior (ruta + `--grep` por nombre) para no romper planes existentes.
4. **Etiquetas con `@`**, como en Cucumber, Karate y Pytest. El recipe ya normaliza con o sin `@` al construir `--grep`, así que las selecciones antiguas (`smoke`) siguen funcionando.
5. **Herencia de etiquetas en el parser, no en el contenedor**: cada test recibe las de sus describes; el contenedor queda con `labels: []`. Así `flattenTests` no necesita cambios y no se tocan Karate/Cucumber/Pytest.

## Risks / Trade-offs

- [Sintaxis no contemplada (macros, títulos con interpolación, `test` renombrado)] → el test no aparece o aparece sin etiquetas; la ejecución por `--grep`/spec sigue siendo la de Playwright. Tests unitarios con los casos habituales y limitación anotada en CONTEXTO.md.
- [Etiquetas en título con interpolación `${}`] → se toman solo las `@tag` literales del título.
- [Proyectos ya registrados con el catálogo anterior] → siguen con ids `ruta:índice` hasta re-inspeccionar; el recipe cae al modo anterior cuando no hay línea (decisión 3).

## Migration Plan

Sin migración de datos. Tras desplegar, re-inspeccionar los proyectos Playwright ya registrados para refrescar su catálogo. Rollback: revertir el commit; los catálogos se regeneran en la siguiente inspección.
