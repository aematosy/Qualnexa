## Context

Render no tiene el código, Java ni navegadores del usuario, y su equipo no es accesible desde internet.

## Goals / Non-Goals

- Goal: Run desde cualquier dispositivo, con el mismo motor que la ejecución local.
- Non-Goal: Custom Command, elegir JDK, ver o editar el código y varias ejecuciones a la vez en un equipo desde la versión publicada.

## Decisions

- **El equipo llama siempre.** Espera larga por HTTPS (`POST /api/runner/v1/next`, 25 s): no abre puertos y no necesita WebSockets.
- **El servidor no envía comandos ni rutas**, solo qué tests y qué entorno. El equipo analiza su código, valida la petición y construye el comando con el `ExecutionService` de siempre. Quien controlara el servidor solo podría lanzar tests que ya existen en las carpetas compartidas.
- **Conexión con un código** de un solo uso y 10 minutos, que se cambia por un token del que solo se guarda el hash.
- **Una petición en espera no lee la base**: Neon solo cobra mientras está despierta. Por lo mismo, el repaso de archivos pasa a ser cada hora si no hubo ejecuciones.
- **Una ejecución a la vez por equipo**: pedir trabajo significa que no hay nada en curso, así que lo que siguiera `RUNNING` se cierra.
- **Datos propios** en `~/.qualnexa-runner`, aparte de los de una Qualnexa local.

## Risks / Trade-offs

- Mientras un equipo está conectado, Render no se duerme: un solo servicio cabe en las 750 horas gratuitas del mes.
- El arranque automático de Linux y Windows está cubierto por tests del archivo que genera, no por una instalación real.
