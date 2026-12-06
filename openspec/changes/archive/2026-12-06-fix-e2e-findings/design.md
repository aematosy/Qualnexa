# Design

## Decisions

1. **Runner que cubre toda la selección**: entre los runners descubiertos (`Karate.run("classpath:…")`), el de ruta base más larga que contenga todos los features seleccionados. Con `karate.options` con rutas, varios runners ejecutarían las mismas rutas; uno solo evita duplicados. Runners que no usan `Karate.run` (p. ej. `Runner.path(...).parallel()`) no se descubren y por tanto no se lanzan.
2. **Outline → scenario por línea**: un ejemplo (`[n.m:línea]`) se enlaza con el candidato del mismo feature con mayor línea menor que la reportada; solo para ejemplos, nunca para scenarios simples.
3. **Refresco de jobs en el frontend** con `setInterval` condicionado (activas o sección Executions abierta) y recarga silenciosa para no parpadear.

## Risks / Trade-offs

- [El runner que cubre todo aplica sus propios tags (p. ej. `~@perf`)] → los tests excluidos por el runner no corren; si una selección queda vacía, la ejecución termina en `ERROR` explicándolo (1.0.1).
