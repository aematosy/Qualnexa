# Design

## Context

Hoy la autenticación está en `server.ts` (unas 300 líneas) y `api/oauth-routes.ts`:
- **Estado en memoria:** usuarios, sesiones, tokens de verificación, buzón y límites de intento viven en `Map` en memoria.
- **Cookie de sesión:** la cookie `sessionId` es un UUID guardado tal cual.
- **OAuth desde el frontend:** el frontend construye la URL del proveedor con un `state` aleatorio que nadie comprueba.
- **Correo:** se envía con Resend por HTTP; sin `RESEND_API_KEY`, va al buzón de desarrollo.
- **API abierta:** ninguna ruta comprueba la sesión.
- **CORS:** está abierto (`origin: true` con `credentials: true`).
- **Frontend:** `App.tsx` carga `/api/auth/me` y permite usar todo como "Guest". El login vive en un panel de perfil.

Persistencia: `node:sqlite` con migraciones por `PRAGMA user_version`, ahora en la versión 4.

La ingesta (fase 2) ya tiene su propio esquema de token (`Authorization: Bearer qnx_…`) y parsers JUnit y Allure combinados en `IngestionService.complete`.

## Goals / Non-Goals

**Goals:**
- Un único punto que decide si una petición está autenticada (hook `onRequest`), con lista blanca explícita.
- Toda la lógica de cuentas fuera de `server.ts`, en un módulo con tests.
- Mismas reglas de alta para email, Google y GitHub.
- Que el E2E completo siga funcionando autenticado.

**Non-Goals:**
- SSO empresarial (SAML/OIDC genérico), 2FA, permisos por proyecto, multi-organización. Eso queda para la fase 5.
- Registrar quién lanzó cada ejecución manual (posible ampliación posterior).
- Relanzar pipelines con las API de GitHub, GitLab o Jenkins.
- Notificaciones por correo de resultados (fase 4); el mailer quedará listo para reutilizarse.

## Decisions

### 1. Sesiones opacas en SQLite, no JWT

**Decisión:**
- Cookie `qnx_session`: 32 bytes aleatorios en base64url, `httpOnly`, `SameSite=Lax`, `Secure` en producción y `path=/`.
- En la tabla `sessions` se guarda solo `sha256(token)`, con `user_id`, `created_at`, `last_seen_at` y `expires_at`.
- Caducidad deslizante de `QUALNEXA_SESSION_DAYS` días (14 por defecto). `last_seen_at` se actualiza como mucho una vez por minuto para no escribir en cada petición.

**Alternativa descartada:** JWT. No se puede revocar (desactivar un usuario o restablecer una contraseña debe cerrar sesiones), y con un solo backend no aporta nada.

### 2. Tokens de un solo uso en una sola tabla

**Decisión:** tabla `auth_tokens` con `token_hash`, `kind` (`VERIFY` | `INVITE` | `RESET`), `email`, `user_id` opcional, `role` (invitaciones), `invited_by`, `created_at`, `expires_at`, `used_at` y `cancelled_at`.
- **Consumo atómico:** `UPDATE … SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > ?`, comprobando que cambió una fila.
- **Reenvío:** al reenviar una verificación o una invitación se anula la anterior y se emite un token nuevo.

### 3. Modelo de usuarios

**Decisión:**
- `users`: `id`, `email` (único, en minúsculas), `name`, `password_hash` (nulo si solo usa OAuth), `role`, `status` (`ACTIVE` | `DISABLED`), `email_verified_at`, `created_at` y `last_login_at`.
- `user_identities`: (`provider`, `subject`) como clave única y `user_id`. La identidad se busca primero por `subject` (id estable del proveedor) y después por email.
- La regla de "no dejar el sistema sin `ADMIN`" se comprueba en una transacción: contar los ADMIN activos distintos del usuario afectado.

### 4. OAuth iniciado en el backend

**Decisión:**
- `GET /api/auth/oauth/:provider/start` genera `state` (32 bytes) y lo guarda en la cookie `qnx_oauth_state` (`httpOnly`, 10 minutos, `SameSite=Lax`, porque la vuelta del proveedor es una navegación de nivel superior). Después redirige al proveedor. No hace falta pasar la invitación: la política de acceso busca la invitación pendiente del email verificado.
- El callback compara el `state` con la cookie en tiempo constante, borra la cookie e intercambia el `code`.
- **Google:** `userinfo` con `verified_email` / `email_verified` obligatorio.
- **GitHub:** `/user/emails`, tomando el email `primary && verified`.
- La `redirect_uri` sale de `QUALNEXA_PUBLIC_URL` (o de `GOOGLE_REDIRECT_URI` / `GITHUB_REDIRECT_URI` si están definidas). Nunca sale de la cabecera `Host`.
- El frontend solo navega a `/api/auth/oauth/:provider/start`. `GET /api/auth/oauth-config` deja de exponer `clientId` y solo dice qué proveedores están habilitados.

**Alternativa descartada:** PKCE desde el frontend. Requiere exponer más lógica en el cliente; el flujo de servidor con `client_secret` es el estándar para una aplicación con backend.

### 5. Política de acceso en una sola función

`decide(email)` (en `AccountService`): decide entre `{ allowed, role, inviteId }` y `{ allowed: false, reason }`.
- **Orden de comprobación:**
  1. invitación pendiente para ese email: se usa su rol (y se marca usada);
  2. instalación sin usuarios (y email en `QUALNEXA_ADMIN_EMAILS` si está definida): `ADMIN`;
  3. dominio permitido o `QUALNEXA_OPEN_SIGNUP`: `MEMBER`;
  4. en otro caso, se deniega.
- **Usos:** la usan el registro con contraseña, la aceptación de invitación y el callback OAuth cuando no hay cuenta.
- **Carrera del primer usuario:** la creación ocurre en una transacción `BEGIN IMMEDIATE` que vuelve a contar usuarios. Dos registros simultáneos no pueden ser ambos `ADMIN`.

### 6. Hook de autenticación con lista blanca

**Decisión:**
- Un `onRequest` global solo actúa en URLs que empiezan por `/api/`.
- **Rutas públicas:** se declaran en una lista con método y prefijo exactos: `/api/auth/*`, salvo las rutas de equipo, que van en `/api/team/*`; `POST /api/ingest/v1/executions`; `GET /api/ingest/qualnexa-publish.sh`; `GET /api/auth/dev-mailbox` fuera de producción.
- **Con sesión válida:** `request.user` queda decorado (`id`, `email`, `name`, `role`).
- **Rutas de `ADMIN`:** usan un `preHandler` `requireAdmin` que responde 403.
- La ruta de ingesta mantiene su propia verificación por token.

**Alternativa descartada:** registrar las rutas protegidas en un plugin con su propio hook. Exige mover el registro de todas las rutas existentes; el hook global con lista blanca es menos invasivo y falla cerrado (una ruta nueva queda protegida por defecto).

### 7. CORS y CSRF (actualizado)

**Decisión:**
- **CORS:** `origin` es exactamente `FRONTEND_URL`, más `QUALNEXA_PUBLIC_URL`. En desarrollo con el proxy de Vite las peticiones son del mismo origen.
- **CSRF:** las cookies `SameSite=Lax` no viajan en POST entre sitios. Además, toda petición mutante (POST/PUT/PATCH/DELETE) autenticada por cookie cuya cabecera `Origin` no sea un origen permitido (el del frontend, sus variantes `localhost`/`127.0.0.1` o el propio host) se rechaza con 403. Se eligió esta comprobación en vez de exigir `Content-Type` JSON porque varias rutas existentes hacen POST sin cuerpo.
- No se añade token anti-CSRF.

### 8. Correo

**Decisión:**
- `Mailer` con dos implementaciones:
  - Resend, si hay `RESEND_API_KEY`;
  - buzón de desarrollo en memoria, si no hay clave y no estamos en producción. En producción sin clave: error claro al invitar o registrarse.
- **Plantillas HTML/texto** sencillas para activación, invitación y restablecimiento. El nombre del invitado o del que invita se escapa en el HTML.
- **Enlaces** con `QUALNEXA_PUBLIC_URL`, por defecto `http://HOST:PORT`. Los de activación e invitación apuntan al frontend (`#/auth/verify?token=…`, `#/auth/invite?token=…`, `#/auth/reset?token=…`), que llama a la API. Así no hay GET que cambie estado y los escáneres de correo no consumen los tokens.
- **Login fallido:** responde siempre igual. El rate limit por email y por IP sigue en memoria, que basta para una instancia.

### 9. Frontend

**Decisión:**
- `AuthGate` envuelve la app:
  - mientras carga `me`, muestra un *splash*;
  - sin sesión, `LoginScreen` a pantalla completa, con pestañas para entrar y crear cuenta, botones de Google y GitHub si están habilitados, "Forgot password" y las rutas `#/auth/*`.
- **Manejo de 401:** un `fetch` global envuelto (`apiFetch`) emite el evento `qualnexa:unauthorized` ante un 401 y el gate vuelve al login. Se sustituye `fetch` solo donde ya se usa `/api`, con un *monkey-patch* acotado de `window.fetch` para no tocar todos los componentes.
- **Equipo:** la sección Team va en Settings.
- **Roles en la interfaz:** las acciones de `ADMIN` (tokens de Integrations, Team) se ocultan según `currentUser.role`, y el backend también las bloquea.

### 10. Nuevos formatos de ingesta

**Cucumber JSON** (`cucumber-json-results-parser.ts`):
- **Formato:** array de features con `uri` y `elements`.
- **Tests:** cada elemento `type: "scenario"` es un test. Los `background` se suman al scenario siguiente.
- **Estado:** `failed` si algún step falla; `undefined`/`pending` cuentan como fallo con categoría "undefined step" (por defecto, Cucumber 7+ es estricto); `skipped` si todos los steps se saltaron.
- **Datos del test:** duración en nanosegundos, suite = nombre de la feature, path = `uri`, line = línea del scenario. Así el `CucumberResultLinker` existente puede enlazar.

**Playwright JSON** (`playwright-json-results-parser.ts`):
- **Formato:** objeto con `config`, `suites` y `stats`.
- **Recorrido:** se recorren las suites anidadas y sus `specs[].tests[]`, con `file` y `line` de la spec.
- **Estado:** `expected` → passed; `unexpected` → failed; `flaky` → passed + flaky; `skipped` → skipped. El error sale del último resultado.

**Reconocimiento:**
- **Clasificación:** `IngestionService` acepta `*.json` y clasifica cada uno por contenido: `-result.json` con `uuid` y `status` es Allure; un array con `elements` es Cucumber; un objeto con `suites` y `config` es Playwright. Los demás se ignoran y se anota una línea en el log.
- **Script:** los globs por defecto añaden `**/cucumber*.json` y `**/playwright-report*.json` / `**/results.json` dentro de `test-results/`.

### 11. Migración 5

**Decisión:** crear `users`, `user_identities`, `sessions` y `auth_tokens` con sus índices (email único, `token_hash` único, `sessions(user_id)`). No se migra nada desde memoria: no hay datos que conservar.

### 12. Configuración editable y secretos cifrados

**Decisión:**
- Tabla `settings` (`key`, `value`, `secret`, `updated_at`, `updated_by`) con una lista cerrada de claves (`settings-catalog`): tipo (`enum`, `string`, `url`, `secret`, `bool`, `int`, `domains`), sección y validación.
- **Cifrado:** los secretos se cifran con AES-256-GCM: `v1:<iv>:<tag>:<texto cifrado>` en base64, con IV aleatorio de 12 bytes. La clave maestra es `QUALNEXA_SECRET_KEY` (sha256 del valor) o un archivo `<dataDir>/secret.key` de 32 bytes que se crea con permisos 600 al arrancar si no existe.
- **Fuente única de configuración:** `effectiveEnv()` devuelve los valores guardados descifrados, sobrescritos por las variables de entorno no vacías. `readAiConfig(effectiveEnv())`, el mailer, OAuth y la política de acceso lo leen en cada uso. Así los cambios aplican sin reiniciar y el código existente apenas cambia.
- **API (solo ADMIN):**
  - `GET /api/settings/config`: por clave, valor (o `{ set, hint }` si es secreto), `source` (`environment` | `settings` | `default`) y `locked`;
  - `PUT /api/settings/config`: parcial; `null` borra;
  - `POST /api/settings/test/ai`;
  - `POST /api/settings/test/email`.
- **Lo que sigue solo por entorno:** `QUALNEXA_ADMIN_EMAILS`, `QUALNEXA_PUBLIC_URL`, `FRONTEND_URL`, `QUALNEXA_SECRET_KEY`, `HOST`/`PORT` (infraestructura y arranque).
- **Interfaz de Settings:** se reorganiza en Profile (funcional), AI, Email, Sign-in & access, Team (solo ADMIN) y se mantienen las pestañas informativas existentes (General, Execution, Runtimes, Project access, Appearance, About). Los secretos se escriben en un campo de contraseña que se vacía al guardar.

**Alternativa descartada:** escribir en el archivo `.env`. Mezcla configuración de despliegue con la de la aplicación, exige reiniciar y deja los secretos en claro.

## Risks / Trade-offs

- **Clave maestra perdida:** si se borra `secret.key` (o cambia `QUALNEXA_SECRET_KEY`), los secretos guardados no se pueden descifrar. Se ignoran con un aviso en Settings ("re-enter") en vez de romper el arranque. Las copias de seguridad deben incluir la clave por separado de la base de datos.

- **Cambio rompedor para clientes de la API sin sesión:** el E2E y cualquier script local. *Mitigación:* el E2E inicia sesión, registrando y activando el primer usuario por el buzón local, y lo documenta. La ingesta CI no cambia.
- **El primer usuario es ADMIN:** en una instancia expuesta, quien llegue primero se queda con ella. *Mitigación:* `QUALNEXA_ADMIN_EMAILS`, y un aviso en CONTEXTO.md para definirla antes de exponer la instancia.
- **El rate limit en memoria se reinicia con el backend:** aceptable para una sola instancia; se documenta.
- **Monkey-patch de `fetch`:** es global, pero solo escucha respuestas 401 de `/api/` y no cambia las peticiones.
- **OAuth real:** sin credenciales de Google/GitHub en la máquina solo se prueba con tests que simulan el proveedor (`fetch` inyectado). Con las credenciales del usuario se prueba de verdad.
- **Cucumber estricto:** contar `undefined`/`pending` como fallo puede no coincidir con una configuración no estricta del proyecto. Se documenta; el mensaje del test dice "undefined step".
