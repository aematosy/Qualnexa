# Tasks

## 1. Infraestructura común

- [x] 1.1 Añadir `config/reports-dir.ts` (`<dataDir>/reports/<jobId>`), el parámetro `context: { reportsDirectory }` en `createInvocation` y `BuildInvocation.environment` copiado por los adapters de comando (Maven, Gradle, Node); verificar con typecheck y los tests existentes
- [x] 1.2 `parseJunitXmlResults` con directorios explícitos (sus `*.xml` se leen directamente) y `ExecutionService` creando el directorio de la ejecución y pasándolo al parser; test con un reporte en un directorio que no se llama `surefire-reports`
- [x] 1.3 (Añadida durante la implementación) Leer JUnit XML con raíz `<testsuites>` (varias suites), que es el formato de Playwright y Pytest; el parser solo entendía `<testsuite>` (Surefire). Test con un reporte de Playwright de dos suites

## 2. Playwright

- [x] 2.1 Añadir al provider Node `--reporter=list,junit,html`, `PLAYWRIGHT_JUNIT_OUTPUT_FILE`, `PLAYWRIGHT_HTML_OPEN=never` y `QUALNEXA_ENVIRONMENT`; tests del comando y del entorno generados para todos, spec, tests y tags

## 3. Pytest

- [x] 3.1 Reescribir el catálogo de `PytestFrameworkAdapter` (node ids, líneas, clases `Test*`, markers de test/clase/módulo sin los de configuración); tests con un archivo que cubra todos los casos del spec
- [x] 3.2 Crear `PythonExecutionRecipeProvider` y `PythonBuildCommandAdapter` (intérprete `.venv`/`venv`/`python3`, objetivos por selección, `-m`, `--junitxml`, `QUALNEXA_ENVIRONMENT`, `canApplySelection`) y registrarlos en `server.ts`; tests del comando generado para los cuatro tipos de selección y de la resolución del intérprete

## 4. Proyectos demo

- [x] 4.1 Crear `examples/playwright-demo` y `examples/pytest-demo` con `examples/README.md` y reglas de `.gitignore`; instalar sus dependencias localmente y comprobar que `npx playwright test` y `.venv/bin/python -m pytest` se ejecutan fuera de Qualnexa con los resultados esperados (fallos incluidos)

## 5. Verificación

- [x] 5.1 E2E contra el backend real con un `QUALNEXA_DATA_DIR` temporal: registrar las dos demos y comprobar el catálogo (node ids, markers, clases; tags de Playwright); ejecutar todos, contenedor, test y etiqueta en cada una, verificando comando, tests ejecutados, `FAILED`/`PASSED` según corresponda, resultado normalizado y `QUALNEXA_ENVIRONMENT` recibido por el proceso
- [x] 5.2 Verificar en el navegador la ejecución de una demo desde la UI (plan, logs, resultado) y su aparición en History
- [x] 5.3 Ejecutar `npm --prefix backend test`, `npm --prefix backend run typecheck`, `npm --prefix frontend test`, `npm --prefix frontend run build`, `npx openspec validate --all --strict` y las E2E de estados, JDK, persistencia, logs e histórico

## Workflow follow-up

- Archivar el change y actualizar `CONTEXTO.md` (tabla de frameworks, roadmap paso 6, bitácora 0.7.0).
