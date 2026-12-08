# Proposal

## Why

"Prepare data" solo permitía elegir filas de Examples. Para preparar los datos de una ejecución hay que poder editar las filas y añadir otras nuevas, también cuando vienen de un CSV o de un Excel, sin salir de Qualnexa.

## What Changes

- Botón **Edit data** en cada tabla de Examples editable: editar celdas, añadir y borrar filas, y guardar.
  - Examples en línea: se reescribe la tabla en el `.feature`, alineada, conservando la indentación y los finales de línea, con `|`, `\` y saltos de línea escapados.
  - CSV (`read('…csv')`): se escribe el archivo conservando el delimitador (`,` o `;`), las comillas, el BOM y la nueva línea final.
  - Excel (`read('…xlsx')`): se sustituyen las filas de datos de la primera hoja, conservando la cabecera, los estilos y las demás hojas. Los números se guardan como números.
- La cabecera no se edita, porque los `<parámetros>` del scenario dependen de ella.
- Las filas vacías se rechazan y la anchura de cada fila debe coincidir con la cabecera (límite de 2000 filas).
- **Control de concurrencia**: cada tabla lleva la versión (hash) del archivo que la contiene. Si el archivo cambió desde que se abrió, el guardado responde 409 y no escribe nada. La escritura es atómica, mediante un archivo temporal y un renombrado.
- Si se edita un `.feature`, el proyecto se reinspecciona para que el catálogo (ids `ruta:línea`) siga cuadrando. La UI recibe el proyecto actualizado.
- Nueva dependencia `exceljs` (MIT) en el backend para leer y escribir `.xlsx`.

## Capabilities

### New Capabilities

(ninguna)

### Modified Capabilities

- `test-explorer`: nuevo requisito "Edición de datos de Examples"; "Datos de Examples desde archivo" incluye Excel.

## Impact

- Backend:
  - `adapters/source/examples-data.ts`, nuevo, con tests.
  - `test-source-reader.ts`: añade `version`, `editable`, `dataFormat` y `sheet`, y la función `saveExamples`.
  - `PUT /api/projects/:id/tests/examples` en `api/test-source-routes.ts`; `server.ts` le pasa el servicio de inspección.
- Frontend: `TestSourceView` (editor), `TestTreePanel`, `ProjectDetailsPage` y `App.tsx` (proyecto actualizado).
- Edita archivos del proyecto del usuario, solo cuando lo pide desde la UI.
