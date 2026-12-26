# Tasks

## 1. Prueba previa

- [x] 1.1 Comprobar PGlite: arranque, reinicio, corte brusco del proceso, disco exFAT y tiempo de inicio
- [x] 1.2 Decidir con esos resultados si se continúa

## 2. Base

- [x] 2.1 Interfaz `all`/`one`/`run`/`transaction` e implementaciones `pg` y PGlite
- [x] 2.2 Esquema inicial y migraciones con bloqueo
- [x] 2.3 Configuración: `DATABASE_URL`, TLS, `QUALNEXA_SECRET_KEY` obligatoria y errores sin credenciales
- [x] 2.4 Regla de lint para promesas sin atender

## 3. Stores y sus llamadas

- [x] 3.1 Ajustes, preferencias y proyectos
- [x] 3.2 Cuentas, sesiones y tokens, con pruebas de peticiones simultáneas
- [x] 3.3 Ejecuciones y logs: orden de escritura, cancelación y reinicio
- [x] 3.4 Tokens de CI e ingesta, con publicación repetida simultánea
- [x] 3.5 IA, notificaciones y analytics

## 4. Importación

- [x] 4.1 Comando de importación aparte; el backend no usa SQLite
- [x] 4.2 Pruebas: base completa, archivo dañado, versión antigua y destino con datos

## 5. Fallos

- [x] 5.1 Respuesta 503 y recuperación sin reiniciar
- [x] 5.2 Cierre ordenado: logs pendientes guardados y conexiones cerradas

## 6. Validación

- [x] 6.1 Tests del backend con PGlite y tests de stores con PostgreSQL real
- [x] 6.2 Recorrido real: cuenta, reinicio, proyecto, ejecución, logs y publicación desde CI
- [x] 6.3 Medir tiempos y transferencia de Dashboard y Reports
- [x] 6.4 Typecheck, lint, build, `openspec validate --all --strict`
- [x] 6.5 `README.md`, `.env.example`, `CONTEXTO.md` y archivar el change
- [x] 6.6 Lanzar `.cmd` y `.bat` en Windows con `cross-spawn` (comprobado el comando generado; falta probarlo en un Windows real)
