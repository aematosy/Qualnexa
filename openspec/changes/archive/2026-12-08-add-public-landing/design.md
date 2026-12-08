# Design

## Context

- **Enrutado actual:** el frontend usa rutas por hash. `AuthGate` carga `GET /api/auth/me` y con `user === null` muestra `AuthScreen`; `authPageFromHash` ya entiende `#/login`, `#/auth/verify|invite|reset` y `#/auth/mailbox`.
- **Caducidad:** el evento `UNAUTHORIZED_EVENT` pone `user` a `null` cuando una petición recibe 401.
- **Pantalla de acceso:** `AuthScreen` tiene un panel `Brand` con tres puntos de valor y modos `signin | signup | forgot` internos, sin ruta propia para el alta.
- **Política de registro:** `GET /api/auth/providers` es pública y devuelve `firstAccount`, `openSignup`, `google`, `github` y `mail`.
- **Tema:** `theme.tsx` y el script de `index.html` usan `localStorage["qualnexa-theme"]` y la clase `dark`.

## Goals / Non-Goals

**Goals:**
- Landing pública en la raíz sin sesión, con contenido real del producto y CTAs según la política.
- No cambiar el comportamiento de los enlaces de correo, del buzón de desarrollo ni de la aplicación con sesión.
- Sin backend nuevo y sin dependencias nuevas (Tailwind + lucide, como el resto).

**Non-Goals:**
- Sitio de marketing separado, blog, precios, formulario de contacto o analítica de visitas.
- SSR o prerender para SEO: es una SPA autoalojada. Solo se añaden metadatos en `index.html`.
- Capturas reales del producto: tendrían nombres de proyectos del usuario. Se usan ilustraciones esquemáticas.
- Internacionalización: la interfaz sigue en inglés, como la aplicación.

## Decisions

### 1. Resolución de ruta pura (`lib/public-route.ts`)

`resolvePublicView(hash, hasSession, sessionLost)` devuelve `"app" | "landing" | "auth" | "mailbox"` más el `AuthPage` y el modo inicial. Reglas:
- **`#/auth/mailbox`:** buzón.
- **Enlaces de correo:** acceso, con o sin sesión (como hoy).
- **Con sesión:** aplicación.
- **`#/login`:** acceso en `signin`.
- **`#/signup`:** acceso en `signup`.
- **Sesión perdida durante el uso (`sessionLost`):** acceso.
- **En otro caso:** landing.

Es una función pura para testearla con vitest sin DOM. `authPageFromHash` se amplía con `#/signup` (`{ kind: "form", mode: "signup" }`).

**Alternativa descartada:** react-router. Añade una dependencia y obliga a migrar el enrutado por hash de toda la aplicación, sin beneficio aquí.

### 2. Caducidad frente a visita nueva

`AuthGate` guarda `sessionLost = true` cuando recibe `UNAUTHORIZED_EVENT` estando con sesión, y al cerrar sesión. Así quien pierde la sesión ve el formulario y no la landing. Al cerrar sesión se navega a `#/login`, como hoy.

### 3. Estructura de la landing (`components/landing/`)

`LandingPage.tsx` compone secciones pequeñas en el mismo archivo o en uno hermano si crece:
- **Cabecera fija:** marca, anclas (Features, How it works) y conmutador de tema; a la derecha los CTAs.
- **Hero:** título, subtítulo, CTAs y la ilustración `PipelineIllustration`. Es un SVG con chips de frameworks a la izquierda, el núcleo Qualnexa en el centro y salidas (Results, Analytics, AI triage, Alerts) a la derecha. No lleva cifras.
- **Franja de frameworks:** Playwright, Pytest, Karate, Cypress, Selenium, Serenity BDD, Cucumber, JUnit, TestNG, Maven, Gradle y Custom command. Son chips de texto con icono genérico: no se usan logos de terceros.
- **Rejilla de funcionalidades:** 9 tarjetas compactas (icono lucide, título y una línea).
- **Cómo funciona:** 3 pasos (Register a project → Run or ingest from CI → Analyze and get alerted).
- **Sección "self-hosted":** los datos se quedan en tu infraestructura; IA con el proveedor que elijas, incluido modelo local.
- **CTA final y pie.**

Los estilos reutilizan las variables de `index.css` (`--surface`, `--accent-strong`, `--text-*`) para que el modo claro y el oscuro salgan de los mismos tokens. El degradado del hero reutiliza el del panel `Brand`.

### 4. CTAs

La landing llama solo a `GET /api/auth/providers` y deriva:

| Política | CTA principal | Secundario | Nota |
|---|---|---|---|
| `firstAccount` | Set up your workspace → `#/signup` | — | "First account becomes the administrator" |
| `openSignup` | Create account → `#/signup` | Sign in → `#/login` | — |
| resto / error | Sign in → `#/login` | — | "Invitation only" |

La derivación es una función pura `landingCtas(providers)` en `lib/public-route.ts`, también testeada.

### 5. Ajustes en `AuthScreen`

- **Modo inicial:** acepta `initialMode` desde la ruta.
- **Vuelta a la landing:** añade "← Qualnexa home" (`#/`) en la cabecera del formulario.
- **Cambio de modo:** al cambiar entre alta e inicio de sesión se actualiza el hash (`#/signup` / `#/login`) para que el botón atrás del navegador funcione.

### 6. Metadatos

`index.html` gana:
- `meta name="description"`;
- `og:title`, `og:description` y `og:type`;
- `theme-color` para claro y oscuro.

No se añade `og:image`: no hay una imagen pública estable y no se quiere publicar una captura.

## Risks / Trade-offs

- **[Enlaces guardados a `#/`]:** quien tenía `#/` en marcadores y no tiene sesión verá la landing en vez del formulario. → Un clic en "Sign in" lo resuelve; la sesión caducada sigue yendo directa al formulario.
- **[Ruta interna de la app en `#/` con sesión]:** sin cambio; la aplicación no depende del hash raíz.
- **[Contenido desactualizado]:** la lista de funcionalidades es estática. → Se documenta en CONTEXTO.md que la landing se revisa al añadir capacidades; el texto describe capacidades generales, no versiones.
- **[Peticiones en la landing]:** `GET /api/auth/me` ya se hace hoy (devuelve 401). La landing añade solo `/api/auth/providers`, que es pública. Ninguna ruta protegida.
