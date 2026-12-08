# Proposal

## Why

Al probar Qualnexa con dos proyectos reales del usuario (`Karate_v2_demo` y `serenity-screenplay`, ambos Maven) aparecieron cuatro fallos que rompen la promesa de "ejecutar exactamente lo seleccionado y medirlo":

1. En Serenity/Cucumber, ejecutar por feature o por scenario lanza **todo** el proyecto (el plan dice "1 test" y corren 2), sin aviso.
2. Ningún resultado se lee cuando el `pom.xml` define un directorio de build propio (`<build><directory>`): ambos proyectos compilan en `~/.cache/maven-builds/<artifactId>`, Qualnexa solo busca reportes dentro del proyecto, y por eso no hay métricas y un test fallido terminaría en `ERROR` en lugar de `FAILED`.
3. El entorno elegido no llega a Serenity: Qualnexa envía `-Dserenity.environment`, pero Serenity usa `-Denvironment` (se ignoró el entorno `ci` headless y se abrió un navegador visible).
4. Los archivos de metadatos de macOS (`._*.feature`) aparecen en el catálogo como features.

## What Changes

- Selección por feature y por scenario para proyectos Cucumber/Serenity mediante `-Dcucumber.features=<feature>[:línea…]`, combinable con tags.
- Si el framework del proyecto no puede aplicar la selección pedida, el plan lo indica: `BLOCKED` con receta de build, `WARNING` con Custom Command (que se ejecuta tal cual). Nunca se ejecuta "todo" en silencio.
- Qualnexa resuelve el directorio de build de Maven declarado en el `pom.xml` (con sus propiedades `${…}`) y busca allí también los reportes JUnit.
- El entorno de Serenity se pasa como `-Denvironment=<env>`.
- El discovery ignora archivos de metadatos del sistema y ocultos (`._*`, `.DS_Store`, nombres que empiezan por `.`).
- Fuera de alcance: POM padres/herencia y perfiles al resolver el directorio de build, directorios de build personalizados en Gradle, multi-módulo, aplicar la selección dentro de un Custom Command.

## Capabilities

### New Capabilities

- `framework-execution`: cómo se traduce el plan (selección de tests y entorno) a la invocación nativa de cada framework, y qué pasa cuando no se puede.

### Modified Capabilities

- `execution-lifecycle`: "Resultados normalizados" pasa a incluir el directorio de build declarado por el proyecto.
- `project-registry`: nuevo requisito sobre qué archivos forman el catálogo de tests.

## Impact

- Backend: nueva `adapters/execution/cucumber/cucumber-selection-strategy.ts`; `maven-execution-recipe-provider.ts` y `gradle-execution-recipe-provider.ts` (tags + restricción de features combinables, soporte de selección); `shared/framework-tag-strategy.ts` y `serenity/serenity-execution-parameter-resolver.ts` (propiedad `environment`); `build-tools/maven-build-tool-detector.ts` y `core/project/model.ts` (`outputDirectory`); `results/junit-xml-results-parser.ts` y `execution-service.ts` (varias raíces de reportes); `core/inspection/file-finder.ts`; `api/execution-routes.ts` (check de selección en el plan); `server.ts`.
- Proyectos ya registrados: hay que volver a inspeccionarlos (conservan su `id`) para que se detecte su directorio de build.
- Sin cambios de frontend ni de API (el check nuevo aparece en la lista de readiness existente).
