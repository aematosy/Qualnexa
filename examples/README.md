# Proyectos demo

Proyectos mínimos para validar Qualnexa de punta a punta con frameworks que
no son Maven. Cada uno tiene tests que pasan, tests que fallan a propósito y
etiquetas, para comprobar selección, resultados y estados.

| Demo | Framework | Qué cubre |
|---|---|---|
| `playwright-demo` | Playwright Test | specs, tags en el título (`@smoke`) y con `{ tag }`, un test fallido. Sin navegador. |
| `pytest-demo` | Pytest | funciones y clases `Test*`, markers de test, clase y módulo, `parametrize`, un test fallido. |

## Preparación

Las dependencias no se versionan. Desde la raíz del repo:

```bash
npm --prefix examples/playwright-demo install
```

```bash
python3 -m venv examples/pytest-demo/.venv
```

```bash
examples/pytest-demo/.venv/bin/pip install -r examples/pytest-demo/requirements.txt
```

Qualnexa usa el `.venv` del proyecto automáticamente.

En discos no APFS (por ejemplo exFAT) macOS crea archivos `._*` dentro del
`.venv`, incluidos `._*.pth`, y Python falla al arrancar con
`UnicodeDecodeError`. Bórralos después de cada instalación:

```bash
find examples -name '._*' -delete
```

## Uso en Qualnexa

Registra la carpeta de cada demo con **Add Project** (ruta local). Los fallos
son intencionados: una ejecución completa de cada demo debe terminar en
`FAILED` con resultados, y una ejecución por `@smoke` en `PASSED`.
