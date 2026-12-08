# Tasks

## 1. Backend

- [x] 1.1 Añadir `inspectedAt?: string` a `ProjectManifest` y fijarlo en `ProjectInspectionService.inspect`
- [x] 1.2 Crear `diffCatalogs(before, after)` (tests antes/después, añadidos, eliminados por id) con tests unitarios
- [x] 1.3 Añadir `POST /api/projects/:id/rescan`: 404 si no existe, 400 para `LOCAL_UPLOAD` y `CI`, re-inspección con nombre y fuente guardados, `saveProject`, respuesta `{ project, summary }`; 400 sin guardar si la inspección falla
- [x] 1.4 Tests de la ruta: tests añadidos/eliminados con `id` y nombre conservados, preferencias conservadas, ruta inexistente sin cambios, upload, solo-CI y 404

## 2. Frontend

- [x] 2.1 Botón "Re-scan" en la cabecera de `ProjectDetailsPage` (deshabilitado con indicación en `LOCAL_UPLOAD`, oculto en `CI`) con estado en curso
- [x] 2.2 Al terminar, actualizar el proyecto vía `onProjectUpdated` y mostrar el resumen; en error, mostrar el mensaje y conservar el catálogo
- [x] 2.3 Mostrar "Last scanned" con la fecha relativa cuando exista `inspectedAt`

## 3. Validación

- [x] 3.1 `npx openspec validate --all --strict`, typecheck y tests del backend, tests y build del frontend
- [x] 3.2 Prueba E2E real en un backend aislado: registrar un proyecto de prueba, añadir y borrar un test en su carpeta, pulsar Re-scan y comprobar catálogo, resumen, `id` e histórico
- [x] 3.3 Actualizar `CONTEXTO.md` (estado, decisión y entrada de bitácora)

## Workflow follow-up

- Archivar el change para actualizar `openspec/specs/project-registry`.
