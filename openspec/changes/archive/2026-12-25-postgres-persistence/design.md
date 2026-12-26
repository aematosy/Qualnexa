# Design

## Context

Los stores usan `node:sqlite`, que es síncrono: entre leer y escribir no se cruza ninguna otra petición. PostgreSQL es asíncrono y esa garantía desaparece. Ese es el riesgo principal del cambio, más que la sintaxis SQL.

## Goals / Non-Goals

**Goals:** mismos datos y mismas respuestas de la API con PostgreSQL; desarrollo local sin instalar una base.

**Non-Goals:** ORM, tabla de resultados por test, varias instancias del backend a la vez, separación por equipos.

## Decisions

### Un solo dialecto: PostgreSQL en la nube y PGlite en local

Mantener SQLite en local obligaría a escribir y probar cada consulta dos veces. PGlite es PostgreSQL compilado a WebAssembly y llega como dependencia npm. Admite una sola conexión, suficiente para un backend local.

Alternativas descartadas: SQLite y PostgreSQL a la vez (doble mantenimiento), Docker en local (hay que instalarlo), un ORM (sustituye consultas que ya funcionan).

### Interfaz mínima

Los stores solo conocen `all`, `one`, `run` y `transaction(fn, lock?)`, con dos implementaciones: `pg` y PGlite. La transacción en curso viaja con la cadena asíncrona (`AsyncLocalStorage`): todo lo que se consulta dentro participa sin pasarla a mano, y no se puede olvidar en una función intermedia. El bloqueo opcional es consultivo de PostgreSQL y ordena las operaciones que leen antes de decidir qué escriben.

PGlite no impide que dos procesos abran la misma carpeta, así que un archivo de bloqueo con latido lo hace. Es un archivo normal, igual en macOS, Linux y Windows.

### Operaciones que necesitan protección

Se resuelven en la base, no con comprobaciones previas:

- alta del primer `ADMIN` y conservación del último;
- uso único de tokens de activación, invitación y restablecimiento;
- publicación repetida desde CI con el mismo `externalId`;
- registro simultáneo del mismo proyecto o correo;
- cancelar una ejecución mientras termina: las escrituras de una ejecución van en orden y un estado final no vuelve atrás.

### Tipos

- El JSON sigue como texto. `JSONB` rechaza el carácter nulo que puede traer la salida de un test, y lo que se filtraba por dentro (`environment`) ya tiene su columna.
- Las fechas siguen siendo texto ISO en UTC, ordenadas con `COLLATE "C"`, para no cambiar la API.
- Donde se ordenaba por `rowid` se añade una columna de identidad.
- PostgreSQL no admite el carácter nulo en textos y SQLite sí: se elimina al guardar logs y resultados.

### Migraciones

Tabla `schema_migrations`, cada migración en su transacción y con bloqueo consultivo, para que dos arranques no migren a la vez. El esquema parte de cero con el estado actual (versión 6 de SQLite).

### Importación desde SQLite

La aplicación no abre SQLite nunca. Lo hace un comando aparte (`npm --prefix backend run import:sqlite`), que se ejecuta una vez con el backend parado. Trabaja sobre una copia temporal del archivo: comprueba su integridad, lo lleva a la última versión de SQLite, lo inserta en una sola transacción y compara los recuentos por tabla. Exige un destino vacío. Si hay un `qualnexa.db` y ninguna cuenta, el backend avisa en el log.

### Fallos

Un error de conexión se convierte en `DatabaseUnavailableError`, que la API devuelve como 503. Lo que solo existe en memoria (el final de una ejecución, sus logs, un análisis de IA ya pagado) se reintenta hasta que la base vuelve; una petición nueva falla enseguida.

La configuración de Settings se lee en cada petición, así que se recuerda 5 segundos. Otro proceso del backend puede tardar ese tiempo en ver un cambio.

### Conexión

Pool pequeño, con TLS y certificado verificado fuera del equipo local. La cadena de conexión solo se lee del entorno y nunca aparece en logs, errores ni Settings. Con `DATABASE_URL`, `QUALNEXA_SECRET_KEY` es obligatoria: la clave no debe depender del disco del servidor.

## Risks / Trade-offs

- **Un `await` olvidado** compila en algunos casos y falla en silencio → regla de lint para promesas sin atender y revisión de cada llamada.
- **PGlite se comporta distinto de un servidor** → los tests de stores se ejecutan también contra un PostgreSQL real antes de cerrar la fase.
- **PGlite en discos exFAT o al cortar el proceso** → prueba previa; si no es fiable, se revisa esta decisión antes de seguir.
- **Transferencia del plan gratuito**: Dashboard y Reports leen ejecuciones completas de hasta 60 días → medir con datos reales y leer solo las columnas necesarias si hace falta.
- **Logs frecuentes por red** → inserción por lotes con el intervalo actual.

## Migration Plan

1. Prueba previa de PGlite; si falla, parar y consultar.
2. Conversión por stores, con los tests pasando en cada paso.
3. Copia de `backend/.data` e importación antes del primer arranque nuevo.
4. Vuelta atrás: la versión anterior sigue leyendo `qualnexa.db`, que no se toca. Lo guardado después del cambio no estaría en ese archivo.

## Open Questions

Ninguna que bloquee la fase. La región de Neon se elige al crear la cuenta, cerca del servidor de la fase 4.
