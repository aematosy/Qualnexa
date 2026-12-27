## Context

El servidor y `RunnerWorker` ya hacían todo esto para el método anterior (cola, espera larga, eventos, resultado). Faltaba que el Agent los usara.

## Decisions

- **Trabaja el motor, no Rust.** `work-session.ts` es el mismo código para `start` y para el Agent. Rust solo enlaza, abre ventanas y vigila.
- **La credencial llega al motor por su entrada estándar**, y queda en memoria. Ni entorno, ni argumentos, ni disco.
- **La carpeta la elige la persona en su equipo, cuando la web lo pide.** La web nunca da ni recibe rutas. Cada lectura comprueba de nuevo que nada lleve fuera.
- **En macOS el selector se abre con AppKit**: el del plugin cuelga de la ventana del Agent y la vuelve a mostrar.
- **Cerrar la ventana conectado la esconde.** Icono en la barra en macOS y Windows; en Linux pediría una biblioteca que muchos escritorios no tienen, así que se vuelve a abrir la app.
- **PATH y JAVA_HOME salen de la shell de la persona** en macOS y Linux: una app abierta con un clic no los recibe.

## Risks / Trade-offs

- Un Agent anterior aparece en Add project sin poder elegir carpeta: se dice que hay que actualizarlo.
- Una ejecución cortada no se reanuda: acaba en ERROR o CANCELLED al momento.
