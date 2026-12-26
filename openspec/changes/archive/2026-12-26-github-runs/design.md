## Context

GitHub Actions ya ejecuta los tests y el paso de Integrations ya publica sus resultados. Faltaba iniciarlo desde Qualnexa y unir ambos extremos.

## Goals / Non-Goals

- Goal: Run en GitHub sin cambiar un workflow que ya publica y admite `workflow_dispatch`.
- Non-Goal: descargar la salida de GitHub, modificar workflows y otros proveedores.

## Decisions

- **Los resultados llegan por la ingesta de siempre.** GitHub devuelve el id de la ejecución al iniciarla, y la publicación lo lleva: con él se completa la ejecución que espera. Las publicaciones de otros jobs de la misma ejecución se guardan aparte, como hasta ahora.
- **Se pregunta lo que pide el workflow** (`workflow_dispatch.inputs`), no etiquetas ni entornos fijos: sirve para cualquier framework.
- **Clave personal limitada a repositorios**, guardada cifrada como los demás secretos. Una GitHub App exigiría registrarla y más pasos al usuario.
- **Consultar cada 10 s solo mientras hay algo en curso.** Un webhook exigiría configurar cada repositorio.
- **Un equipo ofrece proyectos con ids sin significado**: el servidor nunca envía una ruta, solo cuál de los ofrecidos se añade. La oferta está en memoria y se vuelve a pedir tras un reinicio.

## Risks / Trade-offs

- Si el servidor se duerme durante una ejecución larga, la publicación lo despierta y completa la ejecución igualmente.
- Quien pueda ejecutar puede iniciar ese workflow: por defecto, solo administradores.
