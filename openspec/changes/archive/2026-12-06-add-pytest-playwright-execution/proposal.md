# Proposal

## Why

Qualnexa debe ser multi-framework, pero hoy solo ejecuta de punta a punta proyectos Maven/Gradle (Karate, Serenity) y Custom Commands:

- **Playwright:** la rama fusionada trajo una receta (`npx playwright test …`) que aplica la selección, pero no pide reporte JUnit. Sin resultados, un test fallido termina en `ERROR` y no hay métricas.
- **Pytest:** se detecta, pero no tiene receta de ejecución. Además, su catálogo identifica los tests por posición (`archivo:1`), no detecta markers como etiquetas e ignora los tests dentro de clases, así que no se puede ejecutar por test ni por marker.
- Ninguno de los dos se ha probado con un proyecto real.

Es el paso 6 del roadmap.

## What Changes

- **Reportes por ejecución.** Qualnexa pide a Playwright y a Pytest que escriban JUnit XML en un directorio propio de cada ejecución y lo lee junto con los de siempre.
  - Playwright: reporter `junit` añadido al de consola.
  - Pytest: `--junitxml`.
- **Receta de Pytest:**
  - `<python> -m pytest`, usando el intérprete del entorno virtual del proyecto (`.venv` o `venv`) si existe, o `python3` si no.
  - Selección por archivo, por test (node id `archivo::Clase::test`) y por marker (`-m`).
- **Catálogo de Pytest:**
  - Cada test se identifica por su node id y su línea.
  - Los `@pytest.mark.<x>` del test, de su clase y de `pytestmark` pasan a ser etiquetas `@x`.
  - Se descubren también los tests dentro de clases `Test*`.
- **Entorno para Playwright y Pytest:** al no tener una convención estándar, el entorno del plan se pasa como variable de entorno `QUALNEXA_ENVIRONMENT`.
- **Proyectos demo** en `examples/playwright-demo` y `examples/pytest-demo`, con tests que pasan, que fallan, con tags o markers y en clases. Sirven para validar el E2E y como regresión. Sus dependencias (`@playwright/test` por npm, `pytest` en un venv local) no se versionan.
- Fuera de alcance:
  - Navegadores reales en la demo de Playwright: sus tests no abren navegador, así que no hace falta descargar Chromium.
  - Elegir versión de Python o crear entornos virtuales.
  - Cypress y otros frameworks.
  - Los reportes HTML nativos como artifacts.

## Capabilities

### New Capabilities

<!-- Ninguna. -->

### Modified Capabilities

- `framework-execution`: "Selección exacta de tests" incluye Playwright y Pytest; "Entorno del framework" incluye `QUALNEXA_ENVIRONMENT`; nuevo requisito "Reportes pedidos por Qualnexa".
- `execution-lifecycle`: "Resultados normalizados" incluye el directorio de reportes de cada ejecución.
- `project-registry`: nuevo requisito "Catálogo de Pytest".

## Impact

- Backend:
  - Nuevos `adapters/execution/python/python-execution-recipe-provider.ts` y `python-build-command-adapter.ts`.
  - `node-execution-recipe-provider.ts` (reporter JUnit).
  - `adapters/frameworks/pytest-framework-adapter.ts` (node ids, líneas, markers, clases).
  - `core/execution/contracts.ts` y `model.ts` (contexto de reportes en la invocación).
  - `execution-service.ts` (directorio de reportes, variable de entorno).
  - `results/junit-xml-results-parser.ts` (directorios explícitos).
  - `server.ts`.
- Repo:
  - `examples/` con las dos demos.
  - `.gitignore` para `examples/**/node_modules`, `.venv` y resultados.
- Proyectos Pytest ya registrados: hay que reinspeccionarlos (conservan su `id`) para que sus tests usen node ids.
