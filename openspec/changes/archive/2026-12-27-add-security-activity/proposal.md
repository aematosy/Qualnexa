## Why

Antes de abrir el registro hace falta saber quién entra, qué cambia y qué se rechaza, sin guardar secretos.

## What Changes

- Se registran accesos, cuentas nuevas, cambios de acceso, equipos, claves, ajustes y límites alcanzados, durante 90 días.
- Settings → Activity los muestra a quien administra cada espacio.
- El dueño de la instalación ve además las altas, los accesos rechazados y los límites de los demás espacios.
- Settings → Sign-in explica paso a paso cómo obtener las credenciales de Google y GitHub.

## Capabilities

### New Capabilities

- `security-activity`: qué se registra, cuánto dura y quién lo ve.

## Impact

- Base de datos: una tabla nueva. Backend: una ruta y el registro en las rutas de cuentas, equipo, equipos, claves y ajustes. Frontend: una pantalla.
- Fuera de alcance: abrir el registro, que hace el dueño.
