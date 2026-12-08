# Proposal

## Why

Hoy quien abre Qualnexa sin sesión cae directamente en el formulario de acceso. No hay una página que explique qué es la plataforma, qué frameworks admite ni cómo empezar. Es lo único pendiente de la fase 5 de la hoja de ruta (las cuentas de equipo y Settings ya están hechas). La landing sirve para presentar la plataforma a quien recibe el enlace y para llevarle al alta o al acceso adecuados según la política del workspace.

## What Changes

- **Landing pública en `#/`** cuando no hay sesión. Con sesión, `#/` sigue abriendo la aplicación.
- **Contenido estático del producto, sin datos del workspace:**
  - hero con propuesta de valor;
  - franja de frameworks soportados;
  - funcionalidades: ejecución multi-framework, logs en vivo, resultados normalizados, analytics y comparación, histórico y tests inestables, IA con proveedores a elegir, notificaciones, ingesta desde CI y cuentas de equipo;
  - "cómo funciona" en tres pasos y CTA final.
- **Ilustración esquemática** (frameworks → Qualnexa → resultados) en SVG, sin métricas, ejecuciones ni capturas con datos inventados.
- **CTAs según la política real** (`GET /api/auth/providers`, ya pública):
  - primer acceso → "Set up your workspace";
  - registro abierto → "Create account";
  - solo invitación → "Sign in" y la nota "Invitation only".
- **Rutas de acceso directas:** `#/login` abre el inicio de sesión y `#/signup` el alta. El formulario de acceso enlaza de vuelta a la landing.
- **Caducidad de sesión:** si la sesión caduca mientras se usa la aplicación, se sigue mostrando el inicio de sesión, no la landing.
- **Light/dark y responsive:** conmutador de tema en la cabecera de la landing; diseño adaptado a móvil.
- **Metadatos en `index.html`:** descripción, `og:*` y `theme-color`.
- **Sin cambios de backend.**

## Capabilities

### New Capabilities
- `public-landing`: página pública de presentación de Qualnexa, su enrutado frente al acceso y la aplicación, y los CTAs según la política de registro.

### Modified Capabilities
- `team-accounts`: el escenario "Interfaz sin sesión" pasa a distinguir la visita nueva (landing) de la sesión caducada o el enlace de acceso (inicio de sesión).

## Impact

- **Frontend:**
  - nuevo `components/landing/LandingPage.tsx` (y subcomponentes);
  - `lib/public-route.ts` con la resolución del hash y su test;
  - `AuthGate.tsx` decide entre landing, acceso y aplicación;
  - `AuthScreen.tsx` acepta el modo inicial `signup` y enlaza a la landing;
  - `index.html` con los metadatos.
- **Backend:** ninguno. Se reutiliza `GET /api/auth/providers`.
- **Documentación:** CONTEXTO.md marca la fase 5 como hecha.
