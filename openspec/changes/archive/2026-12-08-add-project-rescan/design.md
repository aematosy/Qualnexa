# Design

## Context

- `POST /api/projects/inspect` ya permite re-registrar una ruta: `saveProject` busca el proyecto por `source.location` y conserva su `id`, y las preferencias de ejecución y las ejecuciones están en tablas aparte, indexadas por `id`. Falta un punto de entrada explícito por `id` y la interfaz que lo use.
- `ProjectInspectionService.inspect(name, source)` lanza una excepción si la fuente no se resuelve (ruta inexistente o fuera de `ALLOWED_PROJECT_ROOTS`). Si la carpeta existe pero no se reconoce ningún framework, devuelve un manifest `UNSUPPORTED`.
- Los proyectos `LOCAL_UPLOAD` apuntan a una copia creada por el backend; volver a inspeccionarla no refleja ningún cambio del usuario.
- Las ejecuciones resuelven su plan al crearse, así que reemplazar el manifest no afecta a las que ya están `RUNNING`.

## Goals / Non-Goals

**Goals:**
- Re-analizar un proyecto por `id` reutilizando la inspección y el guardado actuales, sin lógica nueva por framework.
- Dar al usuario un resumen claro de qué cambió en el catálogo.

**Non-Goals:**
- Re-análisis automático (al ejecutar, por watcher del sistema de ficheros o periódico).
- Re-subir proyectos `LOCAL_UPLOAD` desde este botón.
- Detectar cambios en tests individuales (renombrados como tales, cambios de etiquetas por test) más allá de altas y bajas por identificador.

## Decisions

1. **Endpoint dedicado `POST /api/projects/:id/rescan`** en lugar de que la interfaz vuelva a llamar a `/api/projects/inspect` con la ruta. Así el cliente no tiene que conocer la fuente, el backend valida el tipo de proyecto y se puede devolver el resumen. Reutiliza `inspectionService.inspect(stored.name, stored.source)` y `saveProject`, por lo que conserva `id` y nombre sin código nuevo de persistencia.
2. **El resumen se calcula en el backend** comparando los identificadores de tests del catálogo guardado con los del nuevo (función pura `diffCatalogs(before, after)`, con tests propios). Alternativa descartada: calcularlo en el frontend; el backend ya tiene ambos catálogos y así el resultado es determinista y testeable sin interfaz.
3. **Fallo de inspección = nada se guarda.** Como `inspect` lanza antes de `saveProject`, basta con responder 400 con el mensaje. Un resultado `UNSUPPORTED` sí se guarda: la carpeta existe y el manifest refleja su estado real; el usuario lo ve en la página.
4. **Tipos admitidos:** `LOCAL_PATH` y `GIT` (si el servidor tiene resolutor para la fuente; si no, el error del resolutor se devuelve tal cual). `LOCAL_UPLOAD` → 400 "re-upload". `CI` → 400 "no code to scan". `id` desconocido → 404.
5. **`inspectedAt`** opcional en `ProjectManifest`, fijado por `ProjectInspectionService.inspect`, de modo que registro y re-análisis lo rellenan igual. Sin migración: los manifests antiguos simplemente no lo tienen.
6. **Permisos:** igual que registrar un proyecto, cualquier usuario con sesión puede re-analizarlo; no se añade un rol nuevo.
7. **Interfaz:** botón secundario "Re-scan" (icono `RefreshCw` girando mientras dura) junto a "Run all tests" en la cabecera de `ProjectDetailsPage`; al terminar llama a `onProjectUpdated` (ya existente) para actualizar la lista en `App.tsx` y muestra el resumen en línea bajo la cabecera. "Last scanned" con fecha relativa junto a la ruta.

## Risks / Trade-offs

- [Re-análisis de un repositorio grande tarda varios segundos] → La petición es la misma inspección que ya hace el registro; el botón muestra el estado en curso y se deshabilita para evitar dobles envíos.
- [Dos re-análisis simultáneos del mismo proyecto] → Gana el último en guardarse; ambos producen el estado actual de la carpeta, así que el resultado es equivalente.
- [Ids de tests basados en `ruta:línea` (Playwright) cambian al mover código] → El resumen contará altas y bajas aunque sea el mismo test; se acepta, el resumen describe el catálogo, no la identidad lógica del test.
- [Volumen desmontado (disco externo)] → `inspect` falla al acceder a la ruta y el proyecto guardado no se toca.
