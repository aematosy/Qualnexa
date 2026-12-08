## 1. Enrutado público

- [x] 1.1 Crear `frontend/src/lib/public-route.ts` con `resolvePublicView(hash, hasSession, sessionLost)` y `landingCtas(providers)`
- [x] 1.2 Ampliar `authPageFromHash` con `#/signup` (modo inicial de alta)
- [x] 1.3 Tests vitest `public-route.test.ts`: raíz sin sesión → landing, con sesión → app, `#/login`/`#/signup`, enlaces de correo, buzón, sesión perdida; CTAs para `firstAccount`, `openSignup`, invitación y error

## 2. Landing

- [x] 2.1 `components/landing/LandingPage.tsx`: cabecera con anclas, conmutador de tema y CTAs
- [x] 2.2 Hero con `PipelineIllustration` (SVG esquemático, sin cifras)
- [x] 2.3 Franja de frameworks, rejilla de 9 funcionalidades, "cómo funciona" en 3 pasos, sección self-hosted, CTA final y pie
- [x] 2.4 CTAs y nota de invitación desde `GET /api/auth/providers` con `landingCtas`, con fallback a "Sign in" si falla
- [x] 2.5 Responsive (375 px sin scroll horizontal) y modo claro/oscuro con los tokens existentes

## 3. Integración

- [x] 3.1 `AuthGate`: usar `resolvePublicView`, marcar `sessionLost` al recibir 401 con sesión o al cerrar sesión, mostrar la landing
- [x] 3.2 `AuthScreen`: `initialMode`, enlace "Qualnexa home" a `#/` y sincronizar el hash al cambiar entre alta e inicio de sesión
- [x] 3.3 `index.html`: descripción, `og:*` y `theme-color`

## 4. Validación y cierre

- [x] 4.1 Typecheck y build del frontend, tests del frontend y del backend
- [x] 4.2 Verificación en navegador: landing sin sesión (claro/oscuro, móvil), CTAs según política, `#/login`, `#/signup`, vuelta a la landing, login real y caducidad de sesión → formulario; sin peticiones a rutas protegidas desde la landing
- [x] 4.3 `npx openspec validate --all --strict`
- [x] 4.4 Actualizar CONTEXTO.md (fase 5 hecha, bitácora 1.9.0), archivar el change y hacer commit
