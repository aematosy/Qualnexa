## Context

El mismo `ExecutionService` ejecuta en local y en los equipos conectados. El plan elige; la ejecución actúa.

## Goals / Non-Goals

**Goals:** ejecutar en un equipo que solo tiene Qualnexa; no cambiar lo instalado ni los archivos del proyecto.

**Non-Goals:** contenedores, un catálogo de versiones de Maven o Gradle, bibliotecas del sistema operativo.

## Decisions

- **Un `EnvironmentPreparer` por ecosistema** (Java, Node, Python), que devuelve carpetas para el PATH, variables y el programa. El núcleo no conoce frameworks.
- **La preparación ocurre al ejecutar, no en el plan**, con su salida en el log. La ejecución está `RUNNING` sin comando mientras dura.
- **Fuentes oficiales con la suma publicada comprobada:** Adoptium, Apache, Gradle, nodejs.org y uv. Se descomprime aparte y se mueve entera, así que nunca queda a medias.
- **uv para Python:** trae Python y entiende `requirements.txt`, `pyproject.toml` y Poetry. Con un `venv` y `pip` haría falta un Python instalado.
- **Las dependencias de Node van en el `node_modules` del proyecto:** Node solo las busca ahí. No se escribe ningún archivo de bloqueo.
- **Si la descarga falla y hay algo instalado que puede servir, se usa y se dice en el log.**
- **Con Custom Command solo se preparan las herramientas**, no las dependencias.

## Risks / Trade-offs

- La primera ejecución tarda minutos y necesita internet → se conserva para las siguientes y se ve el avance.
- Ocupa espacio (unos 300 MB por Java) → se puede borrar la carpeta: se vuelve a crear.
- Una red de empresa que inspecciona el tráfico → el certificado de `NODE_EXTRA_CA_CERTS` se añade al Java descargado, nunca al del equipo.
