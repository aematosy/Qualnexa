# Proposal

## Why

La interfaz carga todo el código en un solo archivo, no tiene direcciones por pantalla (recargar o compartir un enlace pierde el sitio), y repite tarjetas altas y adornos que restan sitio a los datos. Además, un fallo al guardar la configuración no detenía la ejecución y un doble clic podía lanzarla dos veces.

## What Changes

- Sistema visual común en claro y oscuro: el color de estado se reserva a los resultados.
- Cada pantalla, proyecto, ejecución y pestaña de Settings tiene dirección propia.
- El código de cada pantalla se descarga cuando hace falta; las comprobaciones lentas del servidor solo en su pantalla.
- Animaciones breves en CSS, sin librerías, que respetan "reducir movimiento".
- Un enlace a una pantalla sin sesión pide iniciar sesión y vuelve a ella.
- Configurar y lanzar: un error al guardar detiene el flujo y un plan se lanza una sola vez desde la interfaz.

## Capabilities

### New Capabilities

- `app-shell`: navegación, carga y comportamiento común de la interfaz.

### Modified Capabilities

- `public-landing`: contenido de la landing y enlaces a pantallas sin sesión.

## Impact

- Solo frontend; sin dependencias nuevas y sin cambios en la API ni en los datos.
- Fuera de alcance: idempotencia de planes, límite de concurrencia y artifacts antiguos en el backend.
