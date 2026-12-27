## Why

Una persona nueva no puede entrar sin invitación, y su correo de activación no llega sin dominio propio. Antes de abrir el registro hace falta entrar sin correo y que cada espacio tenga un límite de uso, porque el servidor lo paga una sola persona.

## What Changes

- Google y GitHub son la entrada principal; con el registro abierto, las cuentas nuevas se crean con ellos y no con contraseña.
- Una cuenta en uso ya no se une a un proveedor solo por tener el mismo email: su dueño lo conecta desde su perfil.
- Una invitación se puede aceptar con Google o GitHub aunque su email sea otro.
- Cada espacio, salvo el inicial, tiene límites de proyectos, equipos, ejecuciones y almacenamiento, que cambia el dueño.
- Settings → Usage muestra lo usado y el límite.

## Capabilities

### New Capabilities

- `space-limits`: cuánto puede usar cada espacio y qué ocurre al llegar al límite.

### Modified Capabilities

- `team-accounts`: entrada, vínculo de proveedores, registro, invitaciones y perfil.
- `workspace-settings`: los límites son un ajuste del dueño.

## Impact

- Base de datos: una columna nueva con el tamaño de los archivos de cada ejecución. No borra nada.
- Backend: cuentas, OAuth, proyectos, equipos, ejecuciones, ingesta, logs y limpieza. Frontend: login, perfil y Settings.
- Agent: sin cambios.
- Fuera de alcance: abrir el registro, el registro de eventos de seguridad y una cuenta en varios espacios.
