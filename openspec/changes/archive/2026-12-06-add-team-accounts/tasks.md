# Tasks

## 1. Base de datos y cuentas

- [x] 1.1 Migración 5: `users`, `user_identities`, `sessions`, `auth_tokens` con índices (tests de base de datos: esquema 5, datos anteriores intactos).
- [x] 1.2 Stores de cuentas (`core/accounts/`): usuarios (crear, buscar por email/identidad, rol, estado, protección del último ADMIN), sesiones (crear, validar con caducidad deslizante, revocar por usuario) y tokens de un solo uso con consumo atómico (tests).
- [x] 1.3 Política de acceso `canCreateAccount` (primer usuario y `QUALNEXA_ADMIN_EMAILS`, invitación, dominios, registro abierto) con creación del primer usuario en transacción (tests).
- [x] 1.4 Mailer (Resend / buzón de desarrollo / error en producción sin clave) y plantillas de activación, invitación y restablecimiento con escape HTML (tests).

## 2. Rutas y protección de la API

- [x] 2.1 `api/auth-routes.ts`: registro, login (respuesta uniforme, rate limit), logout, `me` (con rol), verificar email, reenviar verificación, pedir y aplicar restablecimiento, ver y aceptar invitación; retirar el bloque de auth de `server.ts` (tests con Fastify inject).
- [x] 2.2 OAuth reescrito: `start` con `state` en cookie, callback con comprobación de `state`, email verificado, vínculo de identidades, política de acceso e invitación; `oauth-config` sin `clientId` (tests con `fetch` del proveedor simulado: state correcto, manipulado, email no verificado, dominio no permitido).
- [x] 2.3 Hook `onRequest` con lista blanca, `request.user`, `requireAdmin`; CORS restringido a `FRONTEND_URL`/`QUALNEXA_PUBLIC_URL` (tests: 401 sin sesión, ingesta con token sin sesión, 403 de MEMBER).
- [x] 2.4 `api/team-routes.ts` (ADMIN): listar usuarios, cambiar rol, activar/desactivar (cierra sesiones), invitar, listar, reenviar y cancelar invitaciones; tokens de ingesta solo para ADMIN (tests).

## 3. Frontend

- [x] 3.1 `AuthGate` + `LoginScreen` a pantalla completa (entrar, crear cuenta, Google/GitHub si habilitados, olvidé mi contraseña) y páginas `#/auth/verify`, `#/auth/invite`, `#/auth/reset`; manejo global de 401.
- [x] 3.2 Menú de usuario con rol y logout; sección Team en Settings (miembros, roles, estado, invitaciones); ocultar acciones de ADMIN a MEMBER (Integrations).
- [x] 3.3 Botón "Re-run in CI" en el detalle del reporte cuando hay `pipelineUrl`.

## 4. Ingesta

- [x] 4.1 Parser Cucumber JSON (backgrounds, undefined/pending como fallo, duración en ns, suite/path/line para el linker) con fixtures (tests).
- [x] 4.2 Parser Playwright JSON reporter (suites anidadas, expected/unexpected/flaky/skipped, file:line) con fixtures (tests).
- [x] 4.3 Clasificación de `*.json` por contenido en `IngestionService`, JSON desconocidos ignorados con línea en el log; globs por defecto en `ci/qualnexa-publish.sh` (tests del servicio).

## 5. Settings funcional

- [x] 5.1 Tabla `settings` (migración 5), cifrado AES-256-GCM con clave maestra (`QUALNEXA_SECRET_KEY` o `secret.key` 600), catálogo de claves con validación y `effectiveEnv()` con precedencia del entorno; IA, mailer, OAuth y política leen de ahí (tests: cifrado, secreto nunca en la respuesta, entorno manda, clave maestra perdida).
- [x] 5.2 Rutas ADMIN `GET/PUT /api/settings/config`, `POST /api/settings/test/ai` y `/test/email`; perfil propio (`PATCH /api/auth/me`, cambiar contraseña, cerrar otras sesiones) (tests).
- [x] 5.3 Interfaz de Settings: Profile funcional, AI, Email, Sign-in & access (URL de callback para copiar), Team; secretos solo escribibles con pista de 4 caracteres; candado para valores del entorno; botones de prueba.

## 6. Validación y documentación

- [x] 6.1 Typecheck, tests de backend y frontend, build y `openspec validate --all --strict`.
- [x] 6.2 E2E real: `e2e/full_e2e.py` inicia sesión (primer usuario activado por el buzón local) y nueva sección `accounts` (401 sin sesión, primer ADMIN, registro denegado, invitación aceptada como MEMBER, 403 de MEMBER en tokens, desactivar usuario, restablecer contraseña, `state` manipulado); ingesta de un Cucumber JSON real de `serenity-screenplay` o Karate y un Playwright JSON real de `playwright-demo`; todas las secciones anteriores siguen OK; configurar la IA (Ollama) y el correo desde Settings y probarlos; revisión visual de login, Settings, Team y "Re-run in CI".
- [x] 6.3 `.env.example` y CONTEXTO.md (configuración de cuentas, aviso `QUALNEXA_ADMIN_EMAILS`, limitación del aviso de seguridad resuelta, decisiones y bitácora).
