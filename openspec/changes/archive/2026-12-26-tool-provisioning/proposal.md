## Why

Ejecutar en un equipo exigía tener instalado lo que pide cada proyecto: Pytest, Maven o la versión justa de Java. El usuario pidió que Qualnexa compruebe lo que hay y prepare lo que falte, sin instalarlo en el equipo.

## What Changes

- Antes de ejecutar, Qualnexa usa lo instalado si le sirve al proyecto. Lo que falta (Java, Maven, Gradle, Node.js, pnpm, Yarn, Python) lo descarga de su sitio oficial a una carpeta propia.
- Los proyectos Pytest tienen un entorno virtual propio fuera de su carpeta. A los de Playwright se les instalan sus dependencias y navegadores.
- La versión de Java que declara el proyecto se descarga en vez de usar otra.
- La página dice que se están preparando las herramientas, y la preparación se puede detener.

## Capabilities

### New Capabilities

- `tool-provisioning`: preparar lo que un proyecto necesita y el equipo no tiene.

### Modified Capabilities

- `java-runtime-selection`: descargar la versión que falta.

## Impact

Backend (`environment/toolchain`, `adapters/environment`, `ExecutionService`, detectores), Environments y el diálogo de ejecución. Dependencia nueva: `semver`. Se aplica en local y en los equipos conectados; el servidor publicado y GitHub Actions no cambian.
