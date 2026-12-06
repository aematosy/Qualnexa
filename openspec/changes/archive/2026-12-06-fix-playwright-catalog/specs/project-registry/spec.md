# Spec Delta

## ADDED Requirements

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
