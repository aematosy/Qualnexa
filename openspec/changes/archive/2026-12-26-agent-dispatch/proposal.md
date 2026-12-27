## Why

Un equipo ya conectado con Allow no servía para nada en la web: Add project lo trataba como si no estuviera. Quien conecta su equipo espera elegir ahí su carpeta y ejecutar.

## What Changes

- El motor del Agent recibe de Qualnexa las carpetas que hay que elegir y las ejecuciones, y devuelve logs, resultados y archivos.
- Tras Allow, la ventana del Agent se cierra sola y él sigue en segundo plano. La web lleva a elegir la carpeta.
- La ventana del Agent deja de elegir carpetas y de mostrar lo descubierto.
- **BREAKING** (solo entre Agent y motor, que van juntos): protocolo 2, sin `discover`.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `desktop-agent`: segundo plano, carpeta pedida desde la web y trabajo del motor.
- `connected-computers`: proyectos y ejecuciones en equipos con Agent.
- `engine-package`: contrato con el Agent.

## Impact

`backend/src/runner/`, `core/runners/runner-service.ts`, `agent/app/`, `agent/IPC.md` y la web. No cambian ExecutionSelection, ExecutionPlan, ExecutionJob, adapters, parsers ni el ejecutor de procesos. Fuera: instaladores, arranque con el equipo, actualizaciones y reanudar ejecuciones.
