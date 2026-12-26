# Design

## Context

Los artifacts están en `<datos>/artifacts/<ejecución>` y el log de cada ejecución, línea a línea, en `execution_logs`. Las ejecuciones terminadas no cambian.

## Goals / Non-Goals

**Goals:** que borrar el disco del servidor no pierda ningún reporte; que la base no crezca con los logs; que nada se pierda si el almacén falla.

**Non-Goals:** enlaces públicos, subida directa del navegador al almacén, archivos de más de 5 GB, copiar de vuelta de R2 a la carpeta.

## Decisions

### Una interfaz pequeña y dos implementaciones

`put`, `open` y `remove` por clave (`artifacts/<ejecución>/<ruta>`, `logs/<ejecución>.jsonl.gz`). En la carpeta, la clave es la ruta actual, así que los archivos existentes siguen valiendo sin mover nada.

Para S3 se firma con `aws4fetch` sobre `fetch`. El SDK de AWS añade decenas de paquetes y desde 2025 cabeceras de comprobación que han roto subidas a R2; aquí bastan tres operaciones.

### La carpeta local es la sala de espera

Con S3, los archivos se recogen igual en `<datos>/artifacts/<ejecución>` y esa carpeta solo se borra cuando todos están subidos. Lo que quede en ella está pendiente: no hace falta otra lista. Las descargas miran primero ahí y después en S3. Al configurar R2 en una instalación existente, sus archivos suben por el mismo camino.

Una publicación de CI espera al primer intento de subida antes de responder, porque es el caso de un servidor sin disco. Una ejecución local no espera: un vídeo grande no debe retrasar su resultado.

### Log archivado

Al terminar, el log completo se guarda como JSON por líneas comprimido. Solo después, en una transacción, se borran sus filas y se anota `log_location = 'STORE'`. Quien lee consulta primero las filas y, si no hay, la anotación: nunca ve un log a medias. El último log leído se recuerda un minuto en memoria, porque la interfaz los pide por páginas.

### Repaso periódico

Al arrancar y cada 10 minutos: subir lo pendiente, archivar logs de ejecuciones terminadas y aplicar la conservación. Cubre reintentos, reinicios y lo anterior a esta versión.

### Conservación

Dos ajustes, días de archivos y días de logs, vacíos por defecto. Se borra primero el archivo y luego se anota; repetirlo es inofensivo. La ejecución, sus resultados y sus métricas se conservan siempre, y la interfaz dice que los archivos se borraron por antigüedad.

### Credenciales

Solo en variables de entorno, como `DATABASE_URL`: un cambio desde Settings dejaría sin acceso a los archivos ya guardados. Una configuración incompleta o rechazada impide arrancar; un almacén que no responde solo se avisa.

## Risks / Trade-offs

- **R2 real sin probar** → contraste con un servidor S3 que comprueba firmas; queda anotado hasta tener cuenta.
- **Disco perdido antes de subir** → en CI se espera a la subida; en ejecución local, el disco es el del propio equipo.
- **Volver de R2 a la carpeta** → los archivos subidos no se ven hasta volver a configurar R2 o copiarlos.
- **Copia de seguridad** → con logs fuera de la base, hay que copiar base y almacén.

## Migration Plan

La migración 2 añade dos columnas. El primer repaso archiva los logs ya guardados. Volver a una versión anterior requiere restaurar la copia de la base: una versión antigua no abre un esquema más nuevo.
