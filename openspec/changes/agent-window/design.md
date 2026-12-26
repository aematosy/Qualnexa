## Context

El motor empaquetado y probado es la única pieza que conoce proyectos y frameworks.

## Decisions

- **Tauri es solo la ventana.** El paquete del motor entra como recursos, con sus hashes comprobados, en lugar de como un binario único: así es el mismo que se probó.
- **stdin/stdout, no un puerto.** Nadie más puede hablar con el motor, y el cierre de su entrada lo termina aunque el Agent muera de golpe.
- **Se lanza `node` directamente**, no el lanzador del paquete: en Windows dejaría una consola y matarla no mataría el motor.
- **La página no maneja rutas.** Solo pide elegir; la ruta va de la ventana del sistema a Rust.
- **Doble comprobación de la carpeta**, en Rust y en el motor. Un enlace que sale se rechaza en lugar de ignorarse, para no mostrar un proyecto incompleto como completo.

## Risks / Trade-offs

- La ventana del sistema no se puede probar sola: su paso se comprueba a mano.
- La app pesa unos 167 MB sin comprimir, casi todo Node.js.
