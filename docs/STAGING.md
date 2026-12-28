# Staging público

Una copia de Qualnexa en otra dirección, para probar una rama con aplicaciones reales antes de publicarla. No toca producción:

| Pieza | Producción | Staging |
|---|---|---|
| Servicio de Render | `qualnexa`, rama `main` | `qualnexa-staging`, la rama que se prueba |
| Base de datos | rama principal de Neon | rama de Neon sacada de la principal |
| Archivos | almacenamiento S3 | carpeta temporal del servicio, sin claves de S3: no puede leer, cambiar ni borrar los de producción |
| `QUALNEXA_SECRET_KEY` | la suya | otra, generada: no puede abrir las claves guardadas ni usar los accesos de producción |
| Correo y avisos | Resend, canales | no salen: clave inventada y canales borrados de la copia |

## Crear

1. **Neon:** Branches → Create branch, desde la principal, con sus datos. Anota el nombre del equipo (`ep-…neon.tech`), que no es secreto. La dirección completa sí lo es.
2. **Render:** New → Web Service, el mismo repositorio y la rama a probar.
   - Build: `npm ci --include=dev --prefix backend && npm ci --include=dev --prefix frontend && npm run build`
   - Start: `node e2e/staging/prepare.mjs && node backend/dist/server.js`
   - Health check: `/api/platform/status`
3. Variables:

| Variable | Valor |
|---|---|
| `NODE_VERSION`, `QUALNEXA_HOSTED`, `QUALNEXA_CLIENT_IP_HEADER` | como en `render.yaml` |
| `QUALNEXA_STAGING` | `true` |
| `QUALNEXA_STAGING_DB_HOST` | el equipo de la rama de Neon, sin `-pooler` |
| `DATABASE_URL` | la dirección de la **rama**, sin pooling. La escribe su dueño |
| `QUALNEXA_SECRET_KEY` | Generate, nunca la de producción |
| `QUALNEXA_ADMIN_EMAILS` | el correo de quien administra |
| `RESEND_API_KEY`, `EMAIL_FROM` | `none`, `staging@example.invalid` |
| `QUALNEXA_DATA_DIR` | `/tmp/qualnexa` |

`prepare.mjs` se detiene sin tocar nada si es el servicio de producción, si la base no es la anotada o si hay claves de S3. Después migra, compara cada tabla antes y después, borra de la copia sesiones, claves y avisos, y añade una ejecución inventada con contenido que no debe salir y otro espacio.

## Quitar

Borra el servicio en Render y la rama en Neon: contiene una copia de los datos reales.
