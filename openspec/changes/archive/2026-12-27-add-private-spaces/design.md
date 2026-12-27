## Context

Un solo espacio: `projects.location`, `settings.key` y `runners.device_id` son únicos en toda la instalación, y ningún store sabe quién pregunta. La copia, la limpieza de archivos, los avisos y la cola trabajan sin sesión.

## Goals / Non-Goals

**Goals:** que ninguna ruta, evento, caché o conexión MCP entregue algo de otro espacio; conservar todo lo existente.

**Non-Goals:** pertenecer a varios espacios, cuotas, facturación, permisos por proyecto.

## Decisions

- **Una cuenta, un espacio.** `users.workspace_id` y `users.role` (`ADMIN` o `MEMBER` dentro de su espacio). Evita un selector de espacio; permitir varios más adelante solo añade una tabla de pertenencia.
- **Dueño de la instalación aparte.** `users.instance_admin`. La migración lo da a los `ADMIN` cuyo email está en `QUALNEXA_ADMIN_EMAILS` o, si no hay ninguno, al `ADMIN` más antiguo.
- **El espacio es un parámetro obligatorio y tipado** (`WorkspaceId`) en cada función de los stores que lee o cambia datos de alguien. Olvidarlo no compila. Se descarta la seguridad por filas de PostgreSQL: exige una transacción por petición y el dueño de las tablas la evita.
- **404, no 403,** para lo que es de otro espacio: no se revela que existe.
- **Columnas:** `workspace_id` en `projects`, `executions`, `runners`, `ai_analyses`, `ai_conversations`, `settings` y las tablas de avisos. Logs, preferencias y tokens de CI lo heredan de su ejecución o proyecto. Unicidad por espacio: (`workspace_id`, `location`) y (`workspace_id`, `key`).
- **Trabajo sin sesión:** ingesta, equipos, avisos y análisis automáticos toman el espacio del proyecto, del token o del equipo. Limpieza y copia siguen abarcando toda la instalación.
- **Variables de entorno de IA y GitHub** (las de Render): solo valen para el espacio inicial, para que nadie gaste la clave de otro. Los demás ponen la suya.
- **Equipos:** un equipo físico está en un solo espacio. Si otra cuenta lo permite, se desconecta del anterior, cuyo histórico se conserva.

## Risks / Trade-offs

- [Una ruta olvidada enseña datos ajenos] → una prueba recorre todas las rutas registradas con la cuenta de otro espacio y falla si aparece una ruta sin clasificar.
- [La migración falla en producción] → es una transacción: o entra completa o no cambia nada. Antes se prueba con datos de la versión actual y se descarga una copia.
- [Cuentas que ya existen] → siguen compartiendo el espacio inicial; su administrador puede quitarlas.
- [Volver atrás] → el código anterior no filtra por espacio, así que tras crear cuentas ajenas no se vuelve a una versión previa sin cerrar antes el acceso.

## Migration Plan

1. Copia de la base antes de publicar.
2. La migración crea el espacio inicial, le asigna todo y marca al dueño de la instalación.
3. El registro sigue cerrado al publicar; el dueño decide cuándo abrirlo.
