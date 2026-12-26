# Design

## Decisiones

- **`NO_RESULTS` como estado canónico.** `status` es la fuente de la que se derivan `lifecycleStatus` y `testResultStatus`; un estado propio evita que cada pantalla y métrica tenga que combinar campos.
- **Exit code distinto de 0 sin resultados sigue siendo `ERROR`.** Hay una causa técnica que revisar.
- **La presencia del nodo decide el fallo.** `fast-xml-parser` devuelve texto, objeto o lista según la forma del nodo; se normaliza en un único punto. Mensaje: el primero disponible; detalle: todos los textos.
- **Totales por suite.** Los atributos solo cuentan en suites sin tests ni suites hijas, porque la suite padre repite los totales de las anidadas.
