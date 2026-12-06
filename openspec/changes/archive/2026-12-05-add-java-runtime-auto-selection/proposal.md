# Proposal

## Why

Los proyectos Java declaran la versión que necesitan (17, 21…), pero Qualnexa ejecutaba siempre con la JDK por defecto del sistema salvo que el usuario eligiera una a mano, sin avisar si no coincidía. Además, el discovery de JDKs mostraba entradas inválidas en macOS (`/usr`) y rutas de Homebrew que se rompen con cada `brew upgrade`.

## What Changes

- El sistema elige automáticamente, para cada proyecto Java, una JDK instalada que coincida con la versión que declara el proyecto (`.java-version`, `.tool-versions`, `pom.xml` o Gradle).
- Si no hay coincidencia exacta usa la JDK más cercana superior, y si no hay ninguna compatible usa la del sistema; en ambos casos con aviso.
- Una JDK fijada por el usuario en las preferencias del proyecto tiene prioridad, con aviso si es más antigua que la requerida.
- La decisión se toma al crear el plan y se muestra como check de readiness "Java runtime".
- Discovery de JDKs: rutas estables de Homebrew, JDK por defecto real (`JAVA_HOME` heredado o `java_home` en macOS) y sin duplicados de alias.
- UI: la opción por defecto del selector pasa de "System default" a "Automatic".

## Capabilities

### New Capabilities

- `java-runtime-selection`: elección de la JDK con la que se ejecuta un proyecto Java y detección de las JDKs instaladas.

### Modified Capabilities

<!-- Ninguna: execution-lifecycle no cambia sus requisitos. -->

## Impact

- Backend: `environment/jdk-discovery.ts`, `environment/jdk-selection.ts` (nuevo), `environment/java-version.ts` (nuevo), `api/execution-routes.ts`, `core/execution/execution-service.ts`, `core/execution/model.ts` (`ExecutionPlan.runtimeSelection`).
- API: `POST /api/executions/plan` añade el check `java-runtime` y `runtimeSelection.javaHome`; `GET /api/environment/jdks` añade `majorVersion` y cambia las rutas de Homebrew.
- Frontend: `ExecutionConfigurationDialog.tsx`, tipos `environment.ts` y `execution.ts`.
- Preferencias guardadas con rutas antiguas de Homebrew (`Cellar/...`) dejan de aparecer en la lista; se avisa en el plan para elegir otra.
