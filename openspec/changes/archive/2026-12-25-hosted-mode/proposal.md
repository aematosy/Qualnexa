# Proposal

## Why

Qualnexa ya puede guardar datos y archivos fuera del servidor, pero publicarla hoy permitiría a cualquier persona con cuenta ejecutar comandos y leer carpetas del servidor. Es la fase 4 de `docs/PLAN_NUBE.md`, para un solo equipo.

## What Changes

- Un modo nube (`QUALNEXA_HOSTED=true`) sin ejecución local, explorador de carpetas, subida de proyectos ni edición de archivos. Los resultados llegan desde el CI.
- El backend sirve también la web: un servicio y una dirección.
- El arranque comprueba la configuración obligatoria y dice qué falta.
- Protección para internet: cabeceras de seguridad, IP real, límites de publicación y direcciones externas solo públicas.
- Copia de seguridad diaria en el almacén y un comando para restaurarla.
- Invitaciones con un enlace que se puede copiar cuando el correo no llega.
- Definición de despliegue para Render y guía de publicación.

## Capabilities

### New Capabilities

- `hosted-mode`: qué ofrece y qué bloquea la versión publicada, arranque, protección y copias.

### Modified Capabilities

- `team-accounts`: enlace de invitación y corrección de un salto del inicio de sesión con direcciones codificadas.
- `public-landing`: en la nube se abre directamente el acceso.
- `ci-ingestion`: límite de publicaciones y reintentos del script.

## Impact

- **Backend:** configuración, guardas, servidor de la web, copias, invitaciones.
- **Frontend:** oculta lo que no existe en la nube y guía hacia el CI.
- **Dependencia nueva:** `@fastify/static`.
- **Fuera de alcance:** espacios de equipo, botón Run en la nube, crear cuentas o publicar en nombre del usuario.
