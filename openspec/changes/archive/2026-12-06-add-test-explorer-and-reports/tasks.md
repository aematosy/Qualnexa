# Tasks

## 1. Implementación

- [x] 1.1 Serenity: reporte en el directorio de la ejecución y recolección desde ahí (tests de harvester y provider).
- [x] 1.2 Nombre del ZIP `<proyecto>_<ddmmyy>_<hhmm>.zip` (test).
- [x] 1.3 Lector de código fuente y endpoint (tests con Gherkin, CSV, Playwright y Pytest).
- [x] 1.4 `exampleLines` en la selección y el planificador; linkers de Karate y Cucumber; fusión de líneas en Karate (tests).
- [x] 1.5 `TestSourceView` con resaltado de sintaxis, "Prepare data" y vocabulario por framework en el árbol y en la página del proyecto.
- [x] 1.6 `GET /api/analytics/reports` (test) y `ReportsView`.

## 2. Validación

- [x] 2.1 95 tests de backend y 17 de frontend; build; `openspec validate --all --strict`.
- [x] 2.2 E2E completo `e2e/full_e2e.py` en un backend limpio: 71/71 OK. UI verificada: Gherkin, código de Playwright en modo oscuro, ejecución de una fila desde "Prepare data", ZIP con nombre y Reports.
