# Tasks

## 1. Implementación

- [x] 1.1 Runner único que cubre la selección en Karate y "todo" vía estrategia (tests en `maven-execution-recipe-provider.test.ts`).
- [x] 1.2 Ejemplos de outline enlazados al scenario (`karate-result-linker.test.ts`).
- [x] 1.3 Refresco de la lista de ejecuciones en el frontend.
- [x] 1.4 `e2e/full_e2e.py` + `e2e/README.md`.

## 2. Validación

- [x] 2.1 81 tests de backend, build y 13 tests de frontend, `openspec validate --all --strict`.
- [x] 2.2 E2E completo en backend limpio: 64/64 OK (Karate ALL 19/19 una sola vez, todos enlazados); UI verificada en el navegador (ejecución desde la UI, logs en vivo, Executions con ejecuciones externas, History, Reports, Environments, Settings).
