# Proposal

## Why

Qualnexa tiene pantalla de login, pero no protege nada:
- **Ninguna ruta `/api/*` exige sesión.** Cualquiera que llegue al backend puede lanzar ejecuciones, leer resultados o crear tokens de ingesta.
- **Las cuentas viven en memoria** y se pierden al reiniciar.
- **El login con Google y GitHub no comprueba el parámetro `state`**, que es la protección contra CSRF.

Ahora que los pipelines publican resultados con tokens (fase 2), esto es la limitación más grave. También es la base de la fase 5 (cuentas de equipo) y de las notificaciones por correo (fase 4).

Además, se cierran dos limitaciones de la ingesta:
- solo acepta JUnit XML y Allure;
- desde una ejecución publicada no hay forma directa de volver al pipeline para relanzarla.

## What Changes

- **Cuentas persistentes** en SQLite: usuarios, identidades externas (Google/GitHub), sesiones con caducidad y tokens de un solo uso para verificación, invitación y restablecimiento de contraseña. Ningún secreto se guarda en claro: contraseñas con bcrypt, tokens como hash sha256.
- **Dos formas de entrar, que conviven:**
  - Google y GitHub (OAuth). Solo se aceptan emails verificados por el proveedor.
  - Email y contraseña, con correo de activación por Resend. En desarrollo, sin `RESEND_API_KEY`, el correo va al buzón local `/api/auth/dev-mailbox`.
- **OAuth seguro:** el flujo empieza en el backend (`/api/auth/oauth/:provider/start`), que genera `state`, lo guarda en una cookie httpOnly de corta duración y lo comprueba en el callback. El `client_secret` nunca sale del backend.
- **Política de acceso** (quién puede crear cuenta), igual para OAuth y email:
  - el primer usuario, que pasa a ser `ADMIN` (con `QUALNEXA_ADMIN_EMAILS` opcional para fijar quién puede serlo);
  - emails con invitación pendiente;
  - emails de dominios en `QUALNEXA_ALLOWED_DOMAINS`;
  - cualquiera, si `QUALNEXA_OPEN_SIGNUP=true`.

  El resto recibe 403 con el mensaje "pide una invitación a un administrador".
- **Roles `ADMIN` y `MEMBER`:**
  - `ADMIN`: gestiona usuarios (rol, activar/desactivar), invitaciones y tokens de ingesta;
  - `MEMBER`: usa todo lo demás;
  - nunca puede quedar el sistema sin ningún `ADMIN` activo.
- **Invitaciones por correo:** un `ADMIN` invita a un email con un rol; el enlace caduca a los 7 días y sirve para registrarse con contraseña o con Google/GitHub.
- **Restablecer contraseña** por correo, con enlace de un solo uso que caduca en 1 hora; al restablecerla se cierran las sesiones abiertas.
- **API protegida** (**BREAKING** para clientes de la API sin sesión):
  - toda ruta `/api/*` exige sesión válida, salvo:
    - las de autenticación;
    - la ingesta, que sigue usando su token;
    - la descarga del script de publicación;
    - el buzón de desarrollo, solo fuera de producción;
  - CORS restringido a `FRONTEND_URL`;
  - la interfaz muestra la pantalla de login a pantalla completa cuando no hay sesión, y vuelve a ella si una sesión caduca.
- **Sección "Team"** en Settings (solo `ADMIN`): miembros, roles, estado, invitaciones pendientes (reenviar o cancelar).
- **Settings funcional** (hoy solo informa): un `ADMIN` configura desde la interfaz, sin editar `.env` ni reiniciar:
  - **IA:** proveedor, modelo, esfuerzo, URL base y claves de Anthropic y OpenAI;
  - **correo:** clave de Resend y remitente;
  - **inicio de sesión:** credenciales de Google y GitHub, con la URL de callback lista para copiar;
  - **política de acceso:** dominios permitidos, registro abierto y duración de sesión.

  Los secretos se guardan cifrados (AES-256-GCM) y nunca vuelven al navegador: solo se ve si están puestos y sus 4 últimos caracteres. Una variable de entorno definida manda sobre lo guardado y se muestra bloqueada. Botones de prueba: "Test connection" para la IA (llamada real) y "Send test email" (correo real a quien prueba).
- **Perfil propio** en Settings: cambiar nombre y contraseña, ver métodos de acceso vinculados y cerrar las demás sesiones.
- **Ingesta:**
  - acepta reportes **Cucumber JSON** (Cucumber-JVM, Serenity, cucumber-js) y **Playwright JSON reporter**. Los JSON se reconocen por su contenido; los que no son de ningún formato conocido se ignoran y se anotan en el log de la ejecución;
  - el script `qualnexa-publish.sh` los busca por defecto.
- **"Re-run in CI":** las ejecuciones publicadas con URL de pipeline muestran un botón que abre ese pipeline en una pestaña nueva para relanzarlo allí. Qualnexa no relanza pipelines.

## Capabilities

### New Capabilities

- `team-accounts`: cuentas de usuario y sesiones, métodos de acceso (email+contraseña, Google, GitHub), política de registro, roles, invitaciones, verificación y restablecimiento por correo, perfil propio y protección de la API.
- `workspace-settings`: configuración de la instancia editable desde la interfaz (IA, correo, inicio de sesión, política de acceso), con secretos cifrados, precedencia de variables de entorno y pruebas de conexión.

### Modified Capabilities

- `ci-ingestion`:
  - "Tokens de ingesta por proyecto": solo un `ADMIN` puede crearlos y revocarlos;
  - "Publicación de resultados": añade Cucumber JSON y Playwright JSON.
- `execution-history`: "Origen CI de una ejecución" añade la acción "Re-run in CI".

## Impact

- **Backend:**
  - el bloque de auth de `server.ts` y `api/oauth-routes.ts` se sustituye por un módulo `core/accounts/` (stores, política de acceso, mailer) y unas rutas `api/auth-routes.ts`, `api/team-routes.ts` y `api/oauth-routes.ts` (reescrita);
  - un hook `onRequest` exige sesión;
  - migración 5: `users`, `user_identities`, `sessions`, `auth_tokens`;
  - nuevos parsers `results/cucumber-json-results-parser.ts` y `results/playwright-json-results-parser.ts`;
  - la ingesta reconoce los `*.json`;
  - CORS restringido.
- **Frontend:**
  - pantalla de login a pantalla completa (email, Google, GitHub, registro, "olvidé mi contraseña", aceptar invitación);
  - manejo global de 401;
  - menú de usuario con rol;
  - sección Team en Settings;
  - se ocultan las acciones de `ADMIN` a los `MEMBER`;
  - botón "Re-run in CI".
- **Configuración** (`.env.example`, CONTEXTO.md): `QUALNEXA_PUBLIC_URL`, `QUALNEXA_ADMIN_EMAILS`, `QUALNEXA_ALLOWED_DOMAINS`, `QUALNEXA_OPEN_SIGNUP`, `QUALNEXA_SESSION_DAYS`. Se mantienen `GOOGLE_*`, `GITHUB_*`, `RESEND_API_KEY`, `EMAIL_FROM` y `FRONTEND_URL`.
- **E2E (`e2e/full_e2e.py`):**
  - inicia sesión antes de usar la API, registrando el primer usuario y activándolo por el buzón local;
  - nueva sección `accounts`.
- **Compatibilidad:**
  - las cuentas en memoria anteriores se pierden (ya ocurría en cada reinicio);
  - tras actualizar, el primer usuario que se registre será `ADMIN`;
  - los scripts que llamaban a la API sin sesión dejan de funcionar, salvo la ingesta.
- **Clave de cifrado:** `QUALNEXA_SECRET_KEY` o, si falta, `<dataDir>/secret.key` generado con permisos 600. Perder esa clave obliga a volver a introducir los secretos.
- **Sin dependencias nuevas:** bcrypt y `@fastify/cookie` ya están instalados; Resend se usa por HTTP como hoy.
