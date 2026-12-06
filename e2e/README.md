# E2E de Qualnexa

Prueba de punta a punta contra un backend real: registra los proyectos, ejecuta Karate, Serenity, Playwright y Pytest por todas las selecciones (todo, contenedor, test, etiqueta, entorno), prueba configuraciones (JDK fijado, Custom Command, variables, timeout, ejecutable inexistente), cancelación, logs, histórico, dashboard y persistencia.

```bash
# backend desechable (no uses tu .data de desarrollo)
PORT=18092 QUALNEXA_DATA_DIR=/tmp/qualnexa-e2e npm --prefix backend run dev
# en otra terminal (≈2–3 min; Karate y Serenity acceden a sitios externos)
python3 -I e2e/full_e2e.py http://127.0.0.1:18092
python3 -I e2e/full_e2e.py http://127.0.0.1:18092 karate,serenity   # solo algunas secciones
```

Requisitos: dependencias de `examples/` instaladas (ver `examples/README.md`), Maven, JDK 17 y 21, y los proyectos `Karate_v2_demo` y `serenity-screenplay` (rutas configurables con `QUALNEXA_E2E_KARATE` y `QUALNEXA_E2E_SERENITY`). Los tests UI de Karate usan la demo pública de OrangeHRM y pueden fallar por el sitio; Qualnexa debe reportarlo como `FAILED` con resultados.
