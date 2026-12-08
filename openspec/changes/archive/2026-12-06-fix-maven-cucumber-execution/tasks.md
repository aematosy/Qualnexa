# Tasks

## 1. Selección en Cucumber/Serenity

- [x] 1.1 Verificar con el proyecto real `serenity-screenplay` (entorno `ci`, feature de login) que `mvn -B integration-test verify -Dcucumber.features=src/test/resources/features/loginOpenCart.feature:11` ejecuta un solo scenario; si no, pausar y revisar el diseño
- [x] 1.2 Crear `adapters/execution/cucumber/cucumber-selection-strategy.ts` (`CONTAINER`, `TESTS` agrupando líneas por feature, `LABELS` con feature) con tests unitarios de las propiedades generadas; registrarla en `server.ts` para Maven y Gradle
- [x] 1.3 Cambiar los providers de Maven y Gradle para aplicar primero los tags y luego las propiedades de la estrategia, con tests de que Karate genera el mismo comando que antes (tag, feature, scenario, tag+feature) y de que Serenity combina `tags` + `cucumber.features`

## 2. Selección no aplicable

- [x] 2.1 Añadir `canApplySelection` a `ExecutionRecipeProvider` (Maven y Gradle) y `ExecutionService.assessSelection`, y el check `test-selection` en la ruta del plan; tests: framework sin estrategia + feature → `BLOCKED`, Custom Command + selección parcial → `WARNING`, `ALL` → sin check

## 3. Entorno de Serenity

- [x] 3.1 Usar `environment` como propiedad de entorno de Serenity/Cucumber y reconocerla en `SerenityExecutionParameterResolver`; test del comando generado con entorno `ci`

## 4. Resultados en el directorio de build

- [x] 4.1 Resolver `<build><directory>` en `MavenBuildToolDetector` (interpolación de propiedades, `user.home`, `project.*`, rutas relativas; sin resolver → ausente) y añadir `outputDirectory` a `BuildToolDescriptor`; tests con los `pom.xml` de los dos proyectos reales y con casos sin resolver
- [x] 4.2 `parseJunitXmlResults` con varias raíces (proyecto + `outputDirectory`), ignorando `._*.xml`, y `ExecutionService` pasándolas; tests con reportes en una raíz externa y reportes antiguos
- [x] 4.3 (Añadida durante la implementación) Contar solo los reportes creados o reescritos por la ejecución, con una foto `mtimeMs:size` tomada antes de lanzar el proceso en lugar del margen de 5 s; test con un reporte de la ejecución anterior escrito segundos antes

## 5. Catálogo

- [x] 5.1 Hacer que `findFiles` ignore entradas cuyo nombre empieza por `.`; test con `._x.feature`, `.DS_Store` y un directorio oculto

## 6. Verificación con los proyectos reales

- [x] 6.1 Reinspeccionar `Karate_v2_demo` y `serenity-screenplay` (mismo `id`) y comprobar catálogo sin `._*` y `outputDirectory` detectado
- [x] 6.2 Repetir Karate por tag `@smoke`, feature `create-booking.feature` y scenario `auth.feature:8`: misma selección que antes y ahora con resultado normalizado (totales correctos)
- [x] 6.3 Repetir Serenity en entorno `ci` por tag `@Login`, feature `loginOpenCart.feature` y scenario `loginOpenCart.feature:11`: un solo scenario en cada caso, headless (args con `headless=new`), con resultado normalizado; sin ejecutar `registrarUsuario.feature`
- [x] 6.4 Ejecutar `npm --prefix backend test`, `npm --prefix backend run typecheck`, `npm --prefix frontend test`, `npm --prefix frontend run build`, `npx openspec validate --all --strict` y las E2E de estados, JDK, persistencia y logs

## Workflow follow-up

- Archivar el change y actualizar `CONTEXTO.md` (soporte de frameworks, reinspección necesaria, bitácora 0.5.0).
