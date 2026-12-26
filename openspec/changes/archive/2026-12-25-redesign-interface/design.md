# Design

## Decisiones

- **Rutas por hash con funciones puras** (`lib/app-route.ts`), como ya hacía la landing, en vez de añadir un router.
- **`React.lazy` por pantalla y diálogo**, precargados cuando el navegador está libre. La landing y el acceso no descargan la aplicación.
- **Animación solo con CSS** (`transform` y `opacity`, una vez). Las cifras no se animan: un número intermedio sería un dato falso.
- **Listas con resúmenes** (`/api/executions?limit=100`) en lugar de las ejecuciones completas.
- **La ruta pendiente vive en `sessionStorage`**, porque entrar con Google o GitHub sale de la página.

## Riesgos

- El backend sigue aceptando dos ejecuciones del mismo plan si se llama a la API directamente.
