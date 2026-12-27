# project-registry Specification

## Purpose

Definir cómo Qualnexa registra los proyectos de automatización, cómo los identifica de forma estable y cómo conserva los proyectos y sus preferencias de ejecución entre reinicios.

## Requirements

### Requirement: Identidad estable por ubicación

El sistema SHALL identificar cada proyecto por la ubicación de su código dentro de su espacio. Volver a registrar una ubicación en el mismo espacio MUST conservar su `id` y reemplazar su manifest con la nueva inspección, de modo que histórico y preferencias sigan asociados. La misma ubicación en otro espacio SHALL ser otro proyecto.

#### Scenario: Re-registrar la misma ubicación

- **WHEN** se inspecciona de nuevo un proyecto cuya ubicación ya está registrada en el espacio
- **THEN** el proyecto mantiene el mismo `id` y su manifest refleja la nueva inspección

#### Scenario: Registrar una ubicación nueva

- **WHEN** se inspecciona un proyecto en una ubicación no registrada
- **THEN** el sistema crea un proyecto con un `id` nuevo

#### Scenario: Mismo repositorio en dos espacios

- **WHEN** dos cuentas de espacios distintos añaden el mismo repositorio de GitHub
- **THEN** cada una tiene su proyecto, con su propio histórico

### Requirement: Persistencia de proyectos

Los proyectos registrados SHALL guardarse en almacenamiento persistente al registrarse y MUST seguir disponibles (`GET /api/projects`) después de reiniciar el backend.

#### Scenario: Proyectos tras un reinicio

- **WHEN** el backend se reinicia después de registrar proyectos
- **THEN** `GET /api/projects` devuelve los mismos proyectos con los mismos `id`

### Requirement: Persistencia de preferencias de ejecución

Las preferencias de ejecución de un proyecto (Custom Command y JDK fijada) SHALL guardarse en almacenamiento persistente y MUST seguir aplicándose después de reiniciar el backend.

#### Scenario: Custom Command tras un reinicio

- **WHEN** un proyecto tiene un Custom Command configurado y el backend se reinicia
- **THEN** `GET /api/projects/:id/execution-preferences` devuelve el mismo Custom Command y las nuevas ejecuciones lo usan

### Requirement: Ubicación de los datos

Sin `DATABASE_URL`, la base de datos embebida y, sin un almacén S3, los artifacts y logs archivados SHALL guardarse en un directorio configurable mediante la variable de entorno `QUALNEXA_DATA_DIR`, por defecto `backend/.data/`. Si el almacenamiento no puede abrirse, el backend MUST no arrancar y MUST registrar la causa, en lugar de funcionar sin persistencia en silencio.

#### Scenario: Directorio de datos configurado

- **WHEN** el backend arranca con `QUALNEXA_DATA_DIR` definido y sin `DATABASE_URL`
- **THEN** proyectos, preferencias, ejecuciones y artifacts se guardan bajo ese directorio

#### Scenario: Almacenamiento no disponible

- **WHEN** el directorio de datos no se puede crear o el almacenamiento no se puede abrir
- **THEN** el backend termina al arrancar con un error que indica la ruta y la causa

### Requirement: Edición del Custom Command

La interfaz SHALL convertir el texto de argumentos de un Custom Command en una lista de argumentos con reglas de una shell POSIX: separación por espacios, comillas simples literales, comillas dobles con escapes `\"`, `\\`, `\$` y `` \` ``, y `\` fuera de comillas. Al mostrar un Custom Command guardado MUST entrecomillar sus argumentos de modo que guardarlo de nuevo produzca la misma lista, y al guardarlo MUST conservar los campos que la interfaz no edita, como las variables de entorno.

#### Scenario: Argumento entrecomillado

- **WHEN** el usuario escribe `-c 'echo hola; exit 1'` como argumentos
- **THEN** se guardan exactamente dos argumentos: `-c` y `echo hola; exit 1`

#### Scenario: Volver a guardar sin cambios

- **WHEN** el usuario abre un Custom Command guardado y lo guarda sin editarlo
- **THEN** su lista de argumentos y sus variables de entorno no cambian

#### Scenario: Comilla sin cerrar

- **WHEN** el texto de argumentos tiene una comilla sin cerrar
- **THEN** la interfaz muestra el error y no guarda las preferencias ni prepara la ejecución

#### Scenario: Sin interpretación de shell

- **WHEN** los argumentos contienen `$HOME`, `*` o `;` fuera de comillas
- **THEN** se pasan al proceso como texto literal, sin expandirlos

### Requirement: Archivos del catálogo de tests

Al inspeccionar un proyecto, el sistema SHALL ignorar archivos y directorios ocultos (cuyo nombre empieza por `.`), incluidos los archivos de metadatos que crea macOS (`._*`, `.DS_Store`), de modo que no aparezcan como features, specs ni tests.

#### Scenario: Disco con metadatos de macOS

- **WHEN** el proyecto está en un volumen donde macOS crea `._loginOpenCart.feature` junto a `loginOpenCart.feature`
- **THEN** el catálogo contiene solo `loginOpenCart.feature`

### Requirement: Catálogo de Pytest

Al inspeccionar un proyecto Pytest, el sistema SHALL identificar cada test por su node id (`ruta::test` o `ruta::Clase::test`) y su línea, descubrir también los tests definidos en clases `Test*`, y registrar como etiquetas `@<marker>` los markers aplicados con `@pytest.mark.<marker>` al test, a su clase o al módulo (`pytestmark`), excluyendo los markers de configuración (`parametrize`, `skip`, `skipif`, `xfail`, `usefixtures`, `filterwarnings`).

#### Scenario: Test en una clase con marker de clase

- **WHEN** `tests/test_cart.py` define `class TestCart` marcada con `@pytest.mark.smoke` y el método `test_add`
- **THEN** el catálogo contiene el test `tests/test_cart.py::TestCart::test_add` con la etiqueta `@smoke` y la línea de su `def`

#### Scenario: Markers de configuración

- **WHEN** un test usa `@pytest.mark.parametrize` y `@pytest.mark.regression`
- **THEN** su única etiqueta es `@regression`

### Requirement: Tests del catálogo de Playwright

Al inspeccionar un proyecto Playwright, el sistema SHALL registrar como tests solo las llamadas `test`, `test.only`, `test.skip`, `test.fixme` y `test.fail` que reciben un título, sin contar `test.describe`, `test.step`, los hooks ni el código comentado. Cada test MUST identificarse por `ruta:línea`, con la línea de su llamada.

#### Scenario: Describe con tests dentro

- **WHEN** `tests/checkout.spec.ts` define `test.describe("checkout", ...)` con 2 tests dentro
- **THEN** el catálogo contiene 2 tests en ese spec, con ids `tests/checkout.spec.ts:<línea>` de cada `test(`

#### Scenario: Test comentado

- **WHEN** un spec contiene un test dentro de un comentario
- **THEN** ese test no aparece en el catálogo

### Requirement: Etiquetas de Playwright

Las etiquetas de un test de Playwright SHALL registrarse con `@` y ser las `@tag` de su título, las de su opción `tag` y las heredadas de los `test.describe` que lo contienen. Las etiquetas del catálogo MUST ser solo las de sus tests.

#### Scenario: Etiqueta declarada con la opción tag

- **WHEN** un test se declara como `test("applies a discount", { tag: "@regression" }, ...)`
- **THEN** ese test tiene la etiqueta `@regression` y el catálogo la incluye

#### Scenario: Etiquetas heredadas de un describe

- **WHEN** un `test.describe("pagos @api", { tag: ["@slow"] }, ...)` contiene un test sin etiquetas propias
- **THEN** ese test tiene las etiquetas `@api` y `@slow`, y los tests fuera del describe no

#### Scenario: Import del paquete

- **WHEN** un spec importa `@playwright/test` y ninguno de sus tests declara etiquetas
- **THEN** el catálogo no contiene la etiqueta `@playwright` ni ninguna otra para ese spec

#### Scenario: Tests planificados por etiqueta

- **WHEN** se planifica una selección `LABELS` de `@smoke` en un proyecto donde 2 de 5 tests llevan `@smoke`
- **THEN** el plan tiene 2 tests planificados

### Requirement: Proyectos solo-CI

El sistema SHALL permitir registrar un proyecto sin código local (`sourceType` `CI`), identificado por un nombre único, cuyos resultados solo llegan por ingesta. Estos proyectos MUST NOT poder ejecutarse desde Qualnexa y no tienen catálogo de tests.

#### Scenario: Registrar un proyecto solo-CI

- **WHEN** se registra `checkout-web` como proyecto solo-CI
- **THEN** aparece en Projects marcado como "CI only", sin botón de ejecución, y se le pueden crear tokens de ingesta

#### Scenario: Intentar ejecutarlo

- **WHEN** se pide un plan de ejecución para un proyecto solo-CI
- **THEN** el plan queda `BLOCKED` indicando que sus resultados llegan desde CI

### Requirement: Re-análisis de un proyecto

El sistema SHALL permitir re-analizar un proyecto registrado (`POST /api/projects/:id/rescan`) a partir de la fuente guardada. El re-análisis MUST conservar el `id`, el nombre, el histórico de ejecuciones y las preferencias del proyecto, y MUST reemplazar su manifest con el resultado de la nueva inspección. La respuesta SHALL incluir el proyecto actualizado y un resumen de tests antes y después, añadidos y eliminados.

#### Scenario: Tests añadidos y eliminados

- **WHEN** un proyecto registrado por ruta local tenía 42 tests y el usuario añade 4 y borra 1 en la carpeta, y luego lo re-analiza
- **THEN** el proyecto mantiene su `id` y su nombre, su catálogo tiene 45 tests, y el resumen indica `42 → 45`, 4 añadidos y 1 eliminado

#### Scenario: Histórico y preferencias conservados

- **WHEN** se re-analiza un proyecto con ejecuciones previas y un Custom Command configurado
- **THEN** sus ejecuciones siguen apareciendo en su histórico y el Custom Command sigue aplicándose

#### Scenario: Ejecución en curso

- **WHEN** se re-analiza un proyecto mientras una de sus ejecuciones está `RUNNING`
- **THEN** la ejecución en curso continúa con el plan que ya tenía y las ejecuciones nuevas usan el catálogo actualizado

#### Scenario: La ruta ya no es accesible

- **WHEN** se re-analiza un proyecto cuya carpeta no existe, no es legible o está fuera de `ALLOWED_PROJECT_ROOTS`
- **THEN** el sistema responde con un error que indica la causa y el proyecto guardado no cambia

#### Scenario: Proyecto subido

- **WHEN** se pide re-analizar un proyecto `LOCAL_UPLOAD`
- **THEN** el sistema responde con un error que indica que hay que volver a subir el proyecto, y el proyecto no cambia

#### Scenario: Proyecto solo-CI

- **WHEN** se pide re-analizar un proyecto solo-CI
- **THEN** el sistema responde con un error que indica que el proyecto no tiene código que analizar

#### Scenario: Proyecto inexistente

- **WHEN** se pide re-analizar un `id` que no está registrado
- **THEN** el sistema responde 404

### Requirement: Fecha de la última inspección

Cada vez que el sistema inspecciona un proyecto, al registrarlo o al re-analizarlo, SHALL guardar en su manifest la fecha de esa inspección (`inspectedAt`). Los proyectos registrados antes de existir este campo MAY no tenerlo hasta su siguiente inspección.

#### Scenario: Registro y re-análisis

- **WHEN** se registra un proyecto y más tarde se re-analiza
- **THEN** `inspectedAt` refleja la fecha del re-análisis

### Requirement: Re-análisis desde la interfaz

La página de un proyecto SHALL mostrar la fecha de su última inspección, cuando se conoce, y un botón "Re-scan" que lanza el re-análisis, indica que está en curso, actualiza el catálogo mostrado y muestra el resumen de cambios. En proyectos subidos el botón MUST aparecer deshabilitado indicando que hay que volver a subirlos; en proyectos solo-CI MUST NOT aparecer. Si el re-análisis falla, la interfaz MUST mostrar el error y conservar el catálogo anterior.

#### Scenario: Re-scan correcto

- **WHEN** el usuario pulsa "Re-scan" en un proyecto registrado por ruta local
- **THEN** ve un indicador mientras dura, después el catálogo actualizado y un resumen como `42 → 45 tests · +4 · −1`

#### Scenario: Re-scan fallido

- **WHEN** el usuario pulsa "Re-scan" y la carpeta del proyecto ya no existe
- **THEN** la interfaz muestra el error y el catálogo anterior sigue visible

### Requirement: Proyectos de cualquier tipo

El sistema SHALL reconocer proyectos de Cypress, Playwright, WebdriverIO, Jest, Vitest, Mocha, Cucumber, Serenity, Karate, Pytest, JUnit y TestNG, y nombrar la librería que usan cuando es Selenium, REST Assured, Appium o Selenide. Los demás SHALL registrarse con los comandos de test que declaran. Solo una carpeta sin tests ni comandos para ellos MUST rechazarse, diciendo qué se buscó.

#### Scenario: Proyecto de REST Assured

- **WHEN** se registra un proyecto Maven con REST Assured y JUnit 5
- **THEN** se muestra como "REST Assured (JUnit 5)", con sus clases, tests y etiquetas

#### Scenario: Carpeta sin tests

- **WHEN** se elige una carpeta sin herramienta de tests ni comando para ejecutarlos
- **THEN** no se registra y el mensaje lo explica
