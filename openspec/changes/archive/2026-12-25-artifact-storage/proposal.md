# Proposal

## Why

Los reportes, las evidencias y los logs dependen del disco del servidor o llenan la base de datos. Un hosting sin disco persistente los perdería, y el plan gratuito de la base se agotaría con logs. Es la fase 2 de `docs/PLAN_NUBE.md`.

## What Changes

- Un almacén de archivos con dos opciones: la carpeta de datos, o un servicio compatible con S3 (Cloudflare R2) configurado con variables de entorno.
- Los archivos de una ejecución se guardan en el almacén al terminar. Si no responde, quedan en el servidor y se reintenta.
- El log de una ejecución terminada se comprime, pasa al almacén y sale de la base.
- Settings → Storage: dónde se guardan los archivos y cuántos días se conservan archivos y logs. Por defecto no se borra nada.

## Capabilities

### New Capabilities

- `artifact-storage`: elección del almacén, subida, descarga, archivo de logs, conservación y fallos.

### Modified Capabilities

- `execution-lifecycle`: descarga de artifacts y consulta de logs ya archivados o borrados por antigüedad.
- `project-registry`: qué se guarda en el directorio de datos.

## Impact

- **Backend:** almacén nuevo, `execution-log-store`, `execution-store`, ingesta, descarga, Settings y una migración.
- **Frontend:** pestaña Storage y avisos de archivos o logs borrados por antigüedad.
- **Dependencia nueva:** `aws4fetch` (firma de peticiones S3, sin dependencias propias).
- **Fuera de alcance:** proyectos subidos en zip, separación por equipos y publicación.
