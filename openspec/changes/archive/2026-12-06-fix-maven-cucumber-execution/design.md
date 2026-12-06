# Design

## Context

- `MavenExecutionRecipeProvider` (y su gemelo de Gradle) construye propiedades `-D` a partir del plan.
  - Si la selección no es `ALL`, pide un `FrameworkSelectionStrategy` del framework del proyecto. Solo existe la de Karate (`karate.options`).
  - Si no hay estrategia y la selección es `LABELS`, aplica tags con la propiedad del perfil detectado (`tags` en `serenity-screenplay`) o la del framework (`cucumber.filter.tags`).
  - Para `CONTAINER` y `TESTS` sin estrategia no hace nada, y por eso ejecuta todo.
  - Cuando hay estrategia, su resultado **sustituye** a la lógica de tags.
- `resolveFrameworkEnvironmentProperty` devuelve `serenity.environment` para Serenity, y `SerenityExecutionParameterResolver` solo reconoce ese nombre.
- `parseJunitXmlResults(root, since)` busca `surefire-reports` y `failsafe-reports` bajo la raíz del proyecto (profundidad 6). `BuildToolDescriptor` no sabe nada del directorio de build.
- `findFiles` (inspección) descarta algunos directorios conocidos, pero no archivos ocultos ni `._*`.
- Verificado con proyectos reales:
  - Surefire y Failsafe propagan al JVM de tests las propiedades `-D` de la línea de comandos (`karate.options` funcionó sin declararse en el `pom.xml`).
  - El runner de Serenity lee `tags`.
  - Los IDs de test del catálogo son `<ruta relativa>:<línea del Scenario>`.

## Goals / Non-Goals

**Goals:**
- Que tag, feature y scenario funcionen igual en Karate y en Serenity/Cucumber, y que un framework sin soporte lo diga en el plan.
- Leer los resultados de proyectos Maven con `<build><directory>` propio.

**Non-Goals:**
- Herencia de POM padre, perfiles Maven y proyectos multi-módulo al resolver el directorio de build.
- Directorios de build personalizados en Gradle.
- Aplicar la selección a un Custom Command.

## Decisions

**1. `CucumberSelectionStrategy` (frameworks `serenity` y `cucumber`) con `cucumber.features`.**
- `CONTAINER` → `src/…/x.feature`.
- `TESTS` → `src/…/x.feature:11:20,src/…/y.feature:5`, agrupando las líneas por feature.
- `LABELS` con feature → solo restringe features; los tags siguen por la vía actual.
- Son rutas relativas al directorio de trabajo (la raíz del proyecto), que Cucumber acepta en `cucumber.features` y que tienen prioridad sobre `@CucumberOptions(features)`.
- Descartado generar un runner temporal o tocar `@CucumberOptions`: invasivo y dependiente de cada proyecto.
- **Riesgo a verificar en la primera tarea:** que `CucumberWithSerenity` (Serenity 4 / Cucumber 7, JUnit 4) respete `cucumber.features` desde propiedades del sistema. Si no lo hiciera, se pausa la implementación y se revisa este diseño.

**2. Las propiedades de la estrategia se combinan con los tags en lugar de sustituirlos.**
- El provider calcula primero las propiedades de tags (si la selección es `LABELS`) y después aplica encima las de la estrategia.
- Para Karate no cambia nada: su estrategia escribe la misma clave (`karate.options`, con tags incluidos) y gana como hasta ahora.
- Para Cucumber, la estrategia añade `cucumber.features` y los tags quedan en su propiedad.

**3. Saber si una selección es aplicable.**
- `ExecutionRecipeProvider` gana `canApplySelection(project, plan)`:
  - `ALL`: siempre.
  - `LABELS`: si hay propiedad de tags (perfil o framework) o estrategia.
  - `CONTAINER` y `TESTS`: si hay estrategia para algún framework del proyecto.
- `ExecutionService.assessSelection(project, plan, preferences)` devuelve el check `test-selection`: `BLOCKED` si no es aplicable y no hay Custom Command, `WARNING` si hay Custom Command y la selección es parcial, y nada en los demás casos.
- Lo añade la ruta del plan, junto al check `java-runtime`.

**4. Directorio de build de Maven: se resuelve al inspeccionar.**
- `MavenBuildToolDetector` lee `<build><directory>` del `pom.xml` e interpola `${…}`:
  - con las `<properties>` del propio POM, de forma recursiva y hasta 10 niveles;
  - `user.home`;
  - `project.basedir` o `basedir`;
  - `project.artifactId`, `project.version` y `project.groupId`;
  - y relativo a la raíz si no es absoluto.
- Si queda un `${…}` sin resolver, no se informa ningún directorio y se sigue usando solo el proyecto.
- Resultado: `BuildToolDescriptor.outputDirectory` (ruta absoluta), solo cuando difiere de `<raíz>/target`.
- Descartado `mvn help:evaluate`: tarda segundos, puede requerir red y ejecuta código del build durante la inspección.
- Los proyectos ya registrados necesitan reinspección para obtenerlo; se documenta en `CONTEXTO.md`.

**5. Varias raíces de reportes y solo los de esta ejecución.**
- `parseJunitXmlResults(roots, baseline)` busca en el proyecto y en cada `outputDirectory`, deduplicando directorios.
- Se ignoran los `._*.xml`.
- `ExecutionService` pasa las raíces a partir del manifest.
- *Añadido durante la implementación.* El filtro anterior, por fecha de modificación con 5 s de margen, contaba reportes de una ejecución terminada segundos antes (con Karate, por feature, salía `total: 2` cuando había corrido 1).
  - Se sustituye por una foto (`mtimeMs:size`) de los reportes existentes, tomada justo antes de lanzar el proceso.
  - Solo cuentan los archivos nuevos o reescritos.
  - Descartado reducir el margen: con sistemas de archivos de 1 s de resolución, o con ejecuciones encadenadas, siempre queda una ventana de error.

**6. Entorno de Serenity: `environment`.**
- `resolveFrameworkEnvironmentProperty` devuelve `environment` para `serenity` y `cucumber`.
- El resolver de Serenity reconoce `environment` (además de `serenity.environment` por compatibilidad) como parámetro de entorno, para respetar el binding si un `pom.xml` lo declara.

**7. Ocultos fuera del catálogo.**
- `findFiles` descarta cualquier entrada cuyo nombre empiece por `.` (archivo o directorio).
- Así se cubren `._*`, `.DS_Store`, `.git` y `.idea` en un solo punto, y lo aprovechan todos los adapters.

## Risks / Trade-offs

- [`cucumber.features` ignorado por algún runner antiguo] → La primera tarea lo verifica con el proyecto real antes de construir encima.
- [Interpolación incompleta: POM padre, perfiles, propiedades de `settings.xml`] → Si no se resuelve, se vuelve al comportamiento actual, sin falsos positivos.
- [El check `BLOCKED` puede bloquear planes que antes "funcionaban" ejecutando todo] → Es intencionado: antes el resultado era engañoso. La selección "todos" sigue disponible.
- [Escenarios de Cucumber con tags en la línea anterior al `Scenario`] → El ID usa la línea del `Scenario`, que es la que Cucumber espera. Se verifica con el proyecto real.
