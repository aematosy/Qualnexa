# Proposal

## Why

La versión publicada abre directamente el formulario de acceso. El usuario echa en falta la página de presentación, que sí ve en local.

## What Changes

- La landing se muestra también en modo nube, con textos propios: los resultados llegan desde el CI y Qualnexa no ejecuta los tests.
- El formulario de acceso vuelve a tener el enlace a la landing en modo nube.

## Capabilities

### Modified Capabilities

- `public-landing`: visible en modo nube, con contenido según la instalación.

## Impact

Solo frontend: `public-route.ts`, `AuthGate`, `AuthScreen`, `LandingPage` y `PipelineIllustration`.
