# Tasks

## 1. Almacén

- [x] 1.1 Interfaz, carpeta local y S3 con firma, sin credenciales en logs ni errores
- [x] 1.2 Configuración por entorno, validación y comprobación al arrancar

## 2. Archivos

- [x] 2.1 Subida al terminar, espera en la ingesta y reintento
- [x] 2.2 Descarga desde la espera local o el almacén, con 404 y 503 diferenciados
- [x] 2.3 Rutas con `/` también en Windows

## 3. Logs

- [x] 3.1 Migración, archivo del log y lectura por páginas desde el almacén
- [x] 3.2 Repaso periódico, incluidas las ejecuciones anteriores

## 4. Conservación

- [x] 4.1 Ajustes de días y borrado de archivos y logs vencidos
- [x] 4.2 Settings → Storage y avisos en el detalle de la ejecución y en el log

## 5. Validación

- [x] 5.1 Tests con carpeta y con S3, incluidos cortes, y contraste con un servidor S3 que verifica firmas
- [x] 5.2 Recorrido real: ejecutar, borrar el disco del servidor y descargar el reporte
- [x] 5.3 Typecheck, lint, build y `openspec validate --all --strict`
- [x] 5.4 `README.md`, `.env.example`, `CONTEXTO.md` y archivar el change
