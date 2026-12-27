## Context

Ya existían equipos con token propio (`runners`), administradores que los conectan y revocación. Se amplía ese modelo en vez de crear otro.

## Decisions

- **El Agent crea la credencial** y solo envía su hash. Así no viaja en la dirección ni en una respuesta, y preguntar dos veces no la pierde.
- **Solicitudes en memoria**, 5 minutos. Un reinicio del servidor las termina y el Agent ofrece reintentar.
- **Presencia en memoria**: la base solo guarda cuándo se fue, para que Neon pueda dormir.
- **La conexión vive en Rust**, no en el motor: debe seguir informando cuando el motor muere. No ejecuta ni descubre nada.
- **Un solo hilo** con una cola de órdenes: no puede haber dos heartbeats.
- **Sin almacén seguro, solo memoria**: nunca un archivo.

## Risks

- Alguien puede enviar su enlace a un administrador para que permita un equipo ajeno. La página muestra el equipo y avisa; solo pueden permitir los administradores.
- Un solo proceso de servidor: con varios, solicitudes y presencia necesitarían un lugar común.
