## Context

El registro sigue cerrado al terminar este change. Abrirlo es una decisión aparte del dueño.

## Decisions

- **Los límites se cuentan sobre los datos reales**, sin tablas de planes ni contadores: un contador aparte se desajusta. Solo el tamaño de los archivos se guarda por ejecución, porque calcularlo obliga a leerla entera.
- **El espacio inicial no tiene límites**: es de quien paga el servidor.
- **La comprobación va donde se guarda**, no en la pantalla. Los pedidos de un mismo espacio pasan de uno en uno (`inTurn`), suficiente con un solo servidor.
- **Al llenarse el almacenamiento se conservan los resultados** y se descartan los archivos que no caben, con un aviso en el log. Perder el resultado sería peor.
- **El mismo email no une cuentas.** El proveedor puede reasignar un email; la identidad es su identificador. La excepción es una cuenta sin activar: nadie ha demostrado que sea suya.
- **El motivo de la visita al proveedor** (entrar, aceptar una invitación o conectar) viaja en la cookie `httpOnly` del `state`, nunca en la dirección del proveedor.
