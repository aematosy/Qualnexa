## Why

Hoy todas las cuentas comparten los mismos proyectos, ejecuciones, claves y equipos. El usuario pide que cada persona vea su propio espacio y sus proyectos, y nunca los de otra.

## What Changes

- Cada cuenta nueva empieza con un espacio propio y vacío, que administra ella.
- Proyectos, ejecuciones, logs, reportes, métricas, análisis de IA, chats, equipos, tokens, avisos y claves de IA y GitHub pertenecen a un espacio.
- Al invitar se elige: con espacio propio (por defecto) o para compartir el mío.
- La administración de la instalación (correo, acceso, almacenamiento) queda aparte y solo la tiene quien la instaló. No da acceso a los espacios ajenos.
- Lo que ya existe pasa, sin borrar nada, al espacio de las cuentas actuales.

## Capabilities

### New Capabilities

- `private-spaces`: qué pertenece a un espacio y quién puede verlo.

### Modified Capabilities

- `team-accounts`: registro, roles e invitaciones por espacio.
- `project-registry`: la ubicación identifica un proyecto dentro de su espacio.
- `workspace-settings`: ajustes del espacio y de la instalación.
- `connected-computers`: un equipo pertenece a un espacio.

## Impact

- Base de datos: una migración que añade espacios y conserva los datos.
- Backend: stores, rutas, colas y cachés piden siempre el espacio. Frontend: Settings, invitaciones y registro.
- Agent: sin cambios; no hay que reemplazarlo.
- Fuera de alcance: una cuenta en varios espacios, mover proyectos entre espacios, cuotas por espacio y planes de pago.
