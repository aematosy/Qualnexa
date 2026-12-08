# Design

## Decisions

1. **Lectura del código desde el catálogo**: el endpoint solo acepta ids de test del catálogo y rechaza las rutas que salen del proyecto. Por lenguaje: Gherkin va del scenario hasta el siguiente scenario, incluyendo los tags de encima y los Examples; TypeScript/JavaScript usa el bloque de la llamada, con paréntesis emparejados e ignorando strings y comentarios; Python usa la función, sus decoradores y su indentación.
2. **Una fila = un test planificado con la línea de la fila**, conservando el id del scenario. Karate y Cucumber seleccionan una fila de Examples por su línea, comprobado con `data-driven.feature:17`. En Karate, varias rutas al mismo feature se fusionan en `:16:17`, porque si no la misma fila se ejecutaba dos veces. Karate informa de los ejemplos con la línea de `Examples:`, así que el linker usa la línea del scenario (sacada del id) y agrupa por id.
3. **Serenity por ejecución** mediante `serenity.outputDirectory`, sin borrar nada del proyecto. El recolector de artifacts toma el reporte del directorio de la ejecución cuando existe.
4. **Agrupación de fallos** por categoría y por la primera línea del mensaje, enmascarando números, ids, valores entre comillas y rutas.
5. **Resaltado de sintaxis propio y ligero**, sin dependencias nuevas.

## Risks / Trade-offs

- [Examples dinámicos (CSV, `karate.read`)] → solo vista previa; se ejecutan todas las filas.
- [Tests con título calculado o generados] → el visor muestra el bloque de la línea registrada.
