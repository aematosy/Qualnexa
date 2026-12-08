# Design

## Decisions

1. **Escribir en el origen real de los datos**: el `.feature`, el CSV o el `.xlsx`. No se crean copias en Qualnexa, para que lo ejecutado coincida con lo que hay en el repositorio del proyecto.
2. **Versión por hash de contenido** (sha256 truncado) en vez de la fecha de modificación: no depende del sistema de archivos (exFAT) y detecta cualquier cambio externo.
3. **Reescribir solo la tabla**: todas las demás líneas del `.feature` quedan intactas. Si la tabla tiene comentarios entre filas, no se puede editar desde Qualnexa, porque se perderían.
4. **Excel con exceljs**: se modifica solo la primera hoja, porque Karate y Cucumber no tienen una convención para elegir hoja. Las demás hojas y los estilos se conservan.
5. **Reinspección tras editar un `.feature`**: añadir filas desplaza las líneas de los scenarios siguientes del mismo archivo, y los ids del catálogo son `ruta:línea`.

## Risks / Trade-offs

- [`exceljs` arrastra avisos moderados de `npm audit` en dependencias transitivas: `archiver`, `uuid` y `glob`, este último solo en su CLI] → se usa únicamente para leer y escribir libros locales. Revisar cuando haya una versión nueva.
- [Fórmulas en Excel] → se leen como su resultado; al guardar, las filas de datos se escriben como valores.
