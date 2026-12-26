## Why

Conectar un equipo pedía copiar un comando con un código. Quien ya abre Qualnexa en su equipo espera que ella misma deje instalado el ejecutor.

## What Changes

- **Connect this computer** abre la Qualnexa local del equipo, que pregunta si permite a esa página ejecutar tests. **Allow** conecta el equipo y deja el ejecutor instalado.
- El comando queda como alternativa.

## Capabilities

### Modified Capabilities

- `connected-computers`: conexión con permiso en el propio equipo.

## Impact

`runner/setup.ts`, `api/this-computer-routes.ts` (solo en modo local), `runner/autostart.ts`, `ConnectComputer`. La página busca la Qualnexa local en el puerto 8080.
