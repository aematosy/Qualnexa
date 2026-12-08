# Tasks

## 1. Implementación

- [x] 1.1 Reporte con 0 tests → `ERROR` con tests planificados y causas probables (`execution-outcome.test.ts`).
- [x] 1.2 `skippedLabels` en `FrameworkDescriptor`, `@ignore` en Karate y check "Skipped by the framework" en el plan (`execution-planner.test.ts`).

## 2. Validación

- [x] 2.1 Typecheck y 78 tests del backend; `npx openspec validate --all --strict`.
- [x] 2.2 E2E real con `Karate_v2_demo`: `auth-declarative-examples.feature:9` (`@ignore`) queda `BLOCKED` con explicación; `auth.feature` ejecuta 1 test `PASSED`.
