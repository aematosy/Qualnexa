# Design

## Context

- `ExecutionRecipeProvider.createInvocation(project, plan)` devuelve un `BuildInvocation` (tareas, propiedades `-D`, argumentos, filtro de clases), y un `BuildCommandAdapter` lo convierte en `ProcessSpecification` con `environment: {}`.
- **Playwright** (`NodeExecutionRecipeProvider`, de la rama fusionada) genera `playwright test [rutas] [--grep …]`, y el `NodeBuildCommandAdapter` lo ejecuta con `npx`, `pnpm` o `yarn` según el lockfile. No pide reporter.
- **Pytest:** `PytestFrameworkAdapter` usa IDs `archivo:<índice>` y etiquetas vacías, y solo ve funciones `def test_` en la columna 0. No hay provider ni adapter de comando para Python. `PythonBuildToolDetector` detecta pip, Poetry o Pipenv.
- `parseJunitXmlResults(roots, baseline)` busca directorios `surefire-reports`, `failsafe-reports` y `test-results/test` bajo cada raíz. Un directorio con otro nombre no se encuentra.
- En la máquina hay Python 3.9 sin pytest y ningún navegador de Playwright.

## Goals / Non-Goals

**Goals:**
- Playwright y Pytest con resultados, selección y entorno al mismo nivel que Karate y Serenity, sin tocar los archivos de los proyectos.
- Proyectos demo reproducibles para validar y como regresión.

**Non-Goals:**
- Gestionar versiones de Python, crear entornos virtuales o instalar dependencias de los proyectos.
- Navegadores en la demo de Playwright.
- Cypress u otros frameworks.

## Decisions

**1. Directorio de reportes por ejecución: `<dataDir>/reports/<jobId>/`.**
- `config/reports-dir.ts` lo resuelve igual que `artifacts-dir.ts`. `ExecutionService` lo crea antes de construir el comando.
- `createInvocation` recibe un tercer parámetro opcional `context: { reportsDirectory }`. Maven y Gradle lo ignoran.
- Al terminar, `parseJunitXmlResults` recibe además ese directorio como *directorio explícito*, cuyos `*.xml` se leen directamente.
- Descartado escribir en el proyecto (`<proyecto>/.qualnexa/…`): ensucia el repositorio del usuario, y el escáner ignora los directorios ocultos.

**1b. JUnit con raíz `<testsuites>`.** *Añadido durante la implementación.* El parser solo leía reportes cuya raíz es `<testsuite>`, como Surefire. Playwright y Pytest escriben `<testsuites>` con varias suites dentro. Ahora se recorren las suites de ambas formas.

**2. `BuildInvocation.environment`** (opcional). Los adapters de comando lo copian a `ProcessSpecification.environment`. Por ahí viajan `QUALNEXA_ENVIRONMENT` y las variables de los reporters.

**3. Playwright: `--reporter=list,junit,html`**, con:
- `PLAYWRIGHT_JUNIT_OUTPUT_FILE=<reportsDir>/playwright-junit.xml`;
- `PLAYWRIGHT_HTML_OPEN=never`, para que el reporter HTML no abra un servidor y bloquee el proceso;
- `QUALNEXA_ENVIRONMENT` si hay entorno. *Añadido durante la implementación:* el provider de la rama fusionada ya pasaba el entorno como `--project`, porque los entornos detectados de Playwright son los projects del config. Se conserva solo cuando el entorno es uno de esos projects; con otro valor, `--project` haría fallar a Playwright ("Project not found").

Que los reporters vayan por la línea de comandos sustituye a los del `playwright.config` durante la ejecución en Qualnexa. Se mantienen la salida de consola (`list`) y el HTML que recoge el harvester (`playwright-report/`). Descartado generar un config envoltorio que añada `junit` a los reporters del proyecto: depende de cómo exporte su configuración cada proyecto (TS/JS, `defineConfig`, proyectos múltiples).

**4. Pytest: `PythonExecutionRecipeProvider` + `PythonBuildCommandAdapter`.**
- Lo soporta cualquier proyecto con framework `pytest`.
- Intérprete: `<raíz>/.venv/bin/python`, luego `<raíz>/venv/bin/python` (`Scripts\python.exe` en Windows) y, si no, `python3` (`python` en Windows).
- Comando: `<python> -m pytest <objetivos> [-m "<expr>"] --junitxml=<reportsDir>/pytest-junit.xml`.
  - `CONTAINER`: la ruta del archivo.
  - `TESTS`: los node ids.
  - `LABELS`: `-m` con los markers sin `@`, unidos con `or`/`and`, más la ruta si hay contenedor.
- `canApplySelection` es `true` para los cuatro tipos de selección.
- Entorno: `QUALNEXA_ENVIRONMENT`.

**5. Catálogo de Pytest por análisis de líneas** (sin ejecutar Python ni `pytest --collect-only`, que requiere el entorno del proyecto y ejecuta su código).
- Se recorre el archivo línea a línea, registrando la clase `Test*` abierta según la indentación y los decoradores `@pytest.mark.<x>` pendientes. También se lee `pytestmark = pytest.mark.x` o `[...]` a nivel de módulo o de clase.
- Cada `def test_*` produce el id `ruta::[Clase::]nombre`, su línea y las etiquetas (marcas del test, de la clase y del módulo, sin las de configuración).
- Limitación aceptada: no se resuelven markers aplicados de forma dinámica ni tests generados por plugins.

**6. Demos en `examples/`.**
- `playwright-demo`: `@playwright/test` fijado, un config mínimo y tests sin la fixture `page`, para no necesitar navegadores. Incluye uno que pasa, uno que falla y tags en el título (`@smoke`) y con `{ tag }`.
- `pytest-demo`: `pytest.ini` con los markers registrados, tests de función y de clase, un marker de clase, `parametrize`, un fallo y `requirements.txt`.
- `examples/README.md` explica cómo prepararlas (`npm install`, `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt`).
- `node_modules`, `.venv`, `test-results` y `playwright-report` quedan fuera de git.

## Risks / Trade-offs

- [Los reporters por línea de comandos sustituyen a los del proyecto] → Se conservan la consola y el HTML. Un reporter propio del proyecto (por ejemplo Allure) no se genera en ejecuciones de Qualnexa. Queda documentado y se puede revisar más adelante.
- [Sin `.venv`, `python3` del sistema puede no tener pytest] → La ejecución termina en `ERROR` con el mensaje de Python ("No module named pytest") en el log. Es el comportamiento correcto: problema de entorno.
- [Análisis de Pytest por texto] → Cubre los patrones habituales. Si un test no aparece en el catálogo, sigue ejecutándose al seleccionar "todos" o su archivo.
- [Cambian los IDs de tests de Pytest] → Los proyectos registrados deben reinspeccionarse; las ejecuciones antiguas conservan su selección registrada con los IDs viejos.
