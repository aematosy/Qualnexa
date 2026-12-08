# Tasks

## 1. Implementación

- [x] 1.1 `examples-data.ts`: celdas Gherkin con escapes, reescritura de la tabla, CSV (delimitador, comillas, BOM), Excel (primera hoja), escritura atómica y validación (tests).
- [x] 1.2 Lector: `version`, `editable`, `dataFormat` y `sheet`; `saveExamples` con conflicto 409 y validación 422 (tests).
- [x] 1.3 `PUT /api/projects/:id/tests/examples` con reinspección cuando cambia un `.feature`.
- [x] 1.4 Editor en "Prepare data" (editar, añadir y borrar filas; guardar o cancelar; errores) y propagación del proyecto actualizado.

## 2. Validación

- [x] 2.1 99 tests de backend y 17 de frontend; build; `openspec validate --all --strict`.
- [x] 2.2 Verificación real sobre una copia de `Karate_v2_demo`: fila añadida en línea y ejecutada sola (PASSED 1), fila añadida al CSV y ejecutada con todas (PASSED), 409 con versión antigua, 422 con anchura incorrecta, y edición desde la UI.
