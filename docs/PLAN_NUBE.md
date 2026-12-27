# Plan: Qualnexa en la nube

Estado: **fases 1, 2 y 4 preparadas** (2026-12-25), la 4 para un solo equipo. Falta publicar con las cuentas reales: pasos en [`PUBLICAR.md`](PUBLICAR.md). La fase 3 solo hace falta para varios equipos.

## Objetivo

Que cualquier persona invitada use Qualnexa desde el navegador, en cualquier lugar, sin instalar nada. Las pruebas se ejecutan en el CI de cada equipo y Qualnexa recibe, guarda y analiza los resultados.

```text
Navegador ──► Qualnexa (web + API) ──► PostgreSQL (Neon)
                     ▲          └────► Archivos (Neon u otro S3)
CI de cada equipo ───┘
```

## Punto de partida (antes de la fase 1)

| Tema | Entonces | Qué implica |
|---|---|---|
| Base de datos | SQLite en `backend/.data`, 80 funciones de acceso, todas síncronas | PostgreSQL es asíncrono: cambian esas funciones y quien las llama |
| Archivos de ejecuciones | Disco del servidor | Un hosting sin disco persistente los pierde |
| Resultados desde CI | Funciona, con token por proyecto | Se reutiliza tal cual |
| Equipos | Cada cuenta tiene su espacio, desde la 1.33.0 | Pertenecer a varios espacios queda para más adelante |
| Ejecución local | Un usuario con sesión puede lanzar comandos en el servidor | **No se puede publicar así**: hay que desactivarlo en la nube |
| Web y API | Dos procesos; en desarrollo los une el proxy de Vite | En la nube, un solo servicio y una sola dirección |

## Fases

Cada fase es un change de OpenSpec, se aprueba por separado y deja la app funcionando.

### Fase 1. PostgreSQL (`postgres-persistence`): hecha en 1.14.0

- Un solo dialecto SQL. En la nube, Neon mediante `DATABASE_URL`; en local, PostgreSQL embebido (PGlite), que llega con `npm ci` y no se instala aparte.
- Un comando aparte trae una sola vez la cuenta y los datos del `qualnexa.db` anterior, que no se modifica. La app ya no usa SQLite.
- **Terminada cuando:** todos los tests pasan en los dos motores y una cuenta sigue ahí tras reiniciar.

### Fase 2. Archivos en la nube (`artifact-storage`): hecha en 1.15.0

- Un almacén con dos opciones: carpeta local o servicio compatible con S3 (Cloudflare R2).
- Las descargas siguen pasando por Qualnexa, que comprueba la sesión. El almacén no es público.
- Los logs de ejecuciones terminadas se comprimen y pasan al almacén, para no llenar la base.
- Conservación configurable: cuánto tiempo se guardan archivos y logs.
- **Terminada cuando:** se borra el disco del servidor y los reportes siguen descargándose.

### Fase 3. Espacios de equipo (hecha en la 1.33.0, `private-spaces`: una cuenta, un espacio)

- Cada equipo tiene su espacio: proyectos, ejecuciones, ajustes, canales, análisis y tokens.
- Una persona puede pertenecer a varios espacios, con un rol en cada uno. La administración de la instancia (correo, acceso con Google) queda aparte.
- **Terminada cuando:** pruebas automáticas piden cada ruta de la API con la cuenta de otro equipo y nunca reciben datos ajenos.

### Fase 3b. Registro abierto (entrada y límites hechos en la 1.34.0; falta abrirlo)

- Hecho: cuentas con Google o GitHub sin correo de activación, y límites de uso por espacio (`space-limits`) y registro de actividad (`security-activity`).
- Falta: credenciales reales de los proveedores, prueba con dos cuentas reales y activar el registro abierto, que decide el dueño.

### Fase 4. Publicación (`hosted-mode`): código hecho en 1.16.0, falta publicarla

- Modo nube: se desactivan en el servidor la ejecución local, el explorador de carpetas, la subida de proyectos y la edición de archivos. La interfaz explica cómo conectar el CI en su lugar.
- El backend sirve también la web. Render lo instala sin Docker, con `render.yaml`. HTTPS y cookies seguras.
- El arranque exige `DATABASE_URL`, `QUALNEXA_SECRET_KEY`, `QUALNEXA_ADMIN_EMAILS` y correo configurado. Sin alguno, no arranca y dice cuál falta.
- La IP real del visitante para limitar intentos de acceso, límites de publicación por equipo y revisión de las direcciones externas que un equipo puede configurar.
- Copias de seguridad programadas y una restauración ensayada.
- **Terminada cuando:** una persona invitada entra desde otra red, conecta un repositorio y ve su resultado.

### Fase 5. Botón Run en la nube

**Hecho:** en un equipo conectado del usuario (1.20.0, `connected-computers`) y en GitHub Actions (1.21.0, `github-runs`). Falta el recorrido con el GitHub real.

- Run lanza el workflow del equipo en GitHub Actions y muestra su estado hasta recibir el resultado. Otros proveedores, después.
- El permiso se limita a los repositorios que el equipo elija.
- **Terminada cuando:** Run lanza un workflow real y su resultado queda enlazado a esa ejecución.

## Orden y alternativas

El orden es 1, 2, 3, 4 y 5. **No se abre el registro a varios equipos sin la fase 3.** Si al principio solo la usa un equipo, la fase 4 puede ir antes que la 3.

## Costes

Consultados el 2026-12-25; confirmar antes de contratar.

| Servicio | Gratis | Al superarlo |
|---|---|---|
| Neon (base) | 1 GB por proyecto, 100 CU-hora al mes, 5 GB de transferencia | Las escrituras fallan al llegar a 1 GB |
| Neon (archivos, elegido) | 5 GB por proyecto, sin tarjeta; comparte la transferencia con la base | Por confirmar en el plan gratuito |
| Cloudflare R2 (alternativa, pide tarjeta) | 10 GB, descargas sin coste | 0,015 USD por GB al mes |
| Render (servidor) | 750 horas al mes; se duerme tras 15 min y despertar tarda cerca de 1 min | Plan de pago para uso real, por confirmar |
| Resend (correo) | 100 correos al día y 3.000 al mes; sin dominio propio, solo a la dirección del titular | Plan de pago |

Un servidor dormido también retrasa los resultados que envía el CI: por eso el script de publicación espera y reintenta.

## Riesgos

| Riesgo | Cómo se controla |
|---|---|
| Ver datos de otro equipo | Filtro por espacio en el acceso a datos y pruebas en todas las rutas |
| Ejecutar código ajeno en el servidor | La ejecución local no existe en modo nube |
| Dos peticiones a la vez que antes no podían cruzarse | Transacciones y restricciones en la base; pruebas concretas |
| Agotar el plan gratuito | Logs fuera de la base, conservación limitada y medir el consumo |
| Perder la clave de cifrado | Se guarda fuera de la base y su copia se documenta |

## Qué hará falta de ti

- **Fase 1:** nada para desarrollarla. Al final, crear la cuenta de Neon y poner tú la dirección de conexión en `backend/.env`.
- **Fase 2:** un bucket privado en Neon y una clave limitada a ese bucket, que pones tú en `backend/.env` (`QUALNEXA_S3_*`).
- **Fase 4:** cuentas de Neon, Resend y Render, y el código en GitHub. El dominio propio es opcional.
- **Fase 5:** autorizar la conexión con GitHub.

Las claves nunca se comparten por chat ni se suben al repositorio.

## Fuera de este plan

Cobros y planes de pago, acceso empresarial (SAML), aplicación móvil y ejecución de repositorios ajenos en el servidor.

## Fuentes

- [Neon: límites](https://neon.com/faqs/free-plan-limits-and-quotas)
- [Neon: archivos](https://neon.com/docs/storage/overview) y [compatibilidad S3](https://neon.com/docs/storage/s3-compatibility)
- [Cloudflare R2: precios](https://developers.cloudflare.com/r2/pricing/)
- [Render: plan gratuito](https://render.com/docs/free)
- [Render: blueprint](https://render.com/docs/blueprint-spec)
- [Resend: límites](https://resend.com/docs/knowledge-base/account-quotas-and-limits) y [envío sin dominio](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain)
- [PGlite](https://github.com/electric-sql/pglite)
