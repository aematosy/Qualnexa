# Design

## Decisiones

- **Foto previa con `mtime`, `ctime` y tamaño.** Sin `ctime`, un archivo copiado conservando su fecha parecería antiguo. Los estilos y scripts sin cambios se conservan si el reporte tiene archivos nuevos, y `htmlcov` se copia entero porque coverage solo reescribe las páginas que cambian.
- **Cola en memoria, sin persistencia.** Al reiniciar, lo pendiente ya se marca `ERROR`; una cola persistente no aporta nada hoy.
- **Una ejecución por carpeta.** Dos procesos en la misma carpeta sobrescriben sus reportes y ninguna foto previa lo resuelve. Se comparan carpetas, incluidas las anidadas, no ids de proyecto.
- **Repetir un plan responde `200` con la ejecución existente**, no un error: un reintento de red o un doble clic acaba en el mismo sitio.
- **El límite se define solo por variable de entorno.** Es una decisión de despliegue, como el puerto.
- **XML dañado → `ERROR` salvo que ya haya fallos.** El parser acepta archivos cortados y devuelve lo que pudo leer, así que se validan antes; la parte perdida puede contener fallos.
