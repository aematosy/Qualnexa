# Proposal

## Why

En un proyecto registrado por ruta local, Qualnexa ejecuta siempre el código real de la carpeta, pero el catálogo de tests, los frameworks, los entornos y los perfiles de ejecución se guardan al registrar el proyecto y no se actualizan después. Si el usuario añade, renombra o borra tests, la selección de tests y las métricas del proyecto quedan desfasadas, y hoy la única forma de refrescarlas es volver a registrar la misma ruta desde el diálogo de alta, algo poco evidente.

## What Changes

- Nuevo endpoint `POST /api/projects/:id/rescan` que vuelve a analizar un proyecto registrado usando la fuente guardada (tipo, ruta, rama), conserva su `id`, su nombre, su histórico de ejecuciones y sus preferencias, y reemplaza su manifest con la nueva inspección.
- La respuesta incluye el proyecto actualizado y un resumen de los cambios del catálogo: tests antes y después, cuántos se añadieron y cuántos se eliminaron.
- Solo se pueden re-analizar proyectos `LOCAL_PATH` (y `GIT`, si su resolutor está disponible). Los proyectos subidos (`LOCAL_UPLOAD`) responden con un error que indica que hay que volver a subirlos, y los proyectos solo-CI responden que no tienen código que analizar.
- Si la inspección falla (ruta inexistente, fuera de `ALLOWED_PROJECT_ROOTS` o ilegible), el proyecto guardado no cambia.
- El manifest guarda la fecha de la última inspección (`inspectedAt`), tanto al registrar como al re-analizar.
- En la página del proyecto, un botón "Re-scan" junto a "Run all tests" lanza el re-análisis, muestra un indicador mientras dura, actualiza el catálogo en pantalla y muestra el resumen ("42 → 45 tests · +3 · −0"). Se muestra también "Last scanned …". En proyectos subidos el botón aparece deshabilitado con la indicación de volver a subirlo; en proyectos solo-CI no aparece.

## Capabilities

### New Capabilities

_Ninguna._

### Modified Capabilities

- `project-registry`: añade el re-análisis explícito de un proyecto registrado y la fecha de la última inspección.

## Impact

- Backend: `api/project-routes.ts` (nuevo endpoint), `core/inspection/project-inspection-service.ts` (`inspectedAt`), `core/project/model.ts` (campo opcional), un módulo pequeño para comparar catálogos y sus tests.
- Frontend: `components/ProjectDetailsPage.tsx` (botón, estado y resumen), `App.tsx` (actualizar el proyecto en la lista).
- Sin migración de datos: `inspectedAt` es opcional y los proyectos existentes no lo tienen hasta su siguiente análisis.
- Sin cambios para las ejecuciones en curso: siguen con el plan que ya resolvieron.
