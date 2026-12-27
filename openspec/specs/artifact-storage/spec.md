# artifact-storage Specification

## Purpose

Guardar los reportes, las evidencias y los logs de las ejecuciones terminadas en la carpeta de datos o en un servicio compatible con S3, sin depender del disco del servidor, y decidir cuánto tiempo se conservan.

## Requirements

### Requirement: Elección del almacén

El sistema SHALL guardar los archivos y logs archivados en un servicio compatible con S3 cuando está configurado por variables de entorno y, si no, en el directorio de datos. Con una configuración incompleta o que el servicio rechaza, el backend MUST no arrancar y MUST indicar la causa. La interfaz y la API MUST comportarse igual con ambos.

#### Scenario: Sin configurar

- **WHEN** el backend arranca sin variables de S3
- **THEN** usa el directorio de datos y los archivos ya existentes siguen descargándose

#### Scenario: Falta una variable

- **WHEN** hay bucket pero no clave de acceso
- **THEN** el backend no arranca y nombra la variable que falta

### Requirement: Credenciales del almacén

Las claves SHALL leerse solo del entorno y MUST NOT aparecer en logs, respuestas ni Settings. La conexión a un servicio remoto MUST usar HTTPS. Los archivos MUST descargarse a través de Qualnexa, con sesión, y nunca mediante un enlace público del almacén.

#### Scenario: Descarga sin sesión

- **WHEN** se pide un archivo sin haber entrado
- **THEN** la respuesta es 401 y no se consulta el almacén

### Requirement: Archivos en el almacén

Al terminar una ejecución, sus archivos SHALL pasar al almacén. Con S3, la copia del servidor MUST conservarse hasta que todos estén subidos y borrarse después. Una publicación desde CI SHALL esperar al intento de subida antes de responder.

#### Scenario: Disco del servidor perdido

- **WHEN** se borra el directorio de datos después de subir los archivos de una ejecución
- **THEN** sus reportes y su log siguen disponibles

#### Scenario: Instalación existente

- **WHEN** se configura S3 en una instalación con archivos en su carpeta
- **THEN** esos archivos se suben y siguen descargándose

### Requirement: Almacén no disponible

Un fallo del almacén MUST NOT cambiar el resultado de una ejecución ni perder sus archivos: SHALL reintentarse hasta lograrlo, también tras un reinicio. Pedir un archivo que no se puede leer en ese momento SHALL responder 503, distinto del 404 de un archivo que ya no existe.

#### Scenario: Corte al terminar

- **WHEN** el almacén no responde al terminar una ejecución
- **THEN** su estado y resultado se guardan, sus archivos se descargan desde el servidor y se suben cuando el almacén vuelve

### Requirement: Logs archivados

El log de una ejecución terminada SHALL guardarse comprimido en el almacén y salir de la base de datos solo después de confirmarse. Su consulta por páginas MUST devolver las mismas entradas antes y después.

#### Scenario: Log de una ejecución antigua

- **WHEN** se abre el log de una ejecución ya archivada
- **THEN** se ven todas sus líneas en el mismo orden, con su hora y su origen

### Requirement: Conservación

Un `ADMIN` SHALL poder fijar cuántos días se conservan los archivos y cuántos los logs. Sin fijarlo MUST NOT borrarse nada. Al vencer, el sistema SHALL borrar esos archivos o ese log y conservar la ejecución, sus resultados y sus métricas, indicando que se borraron por antigüedad.

#### Scenario: Archivos vencidos

- **WHEN** los archivos se conservan 30 días y una ejecución terminó hace 31
- **THEN** sus archivos se borran del almacén y su detalle sigue mostrando los resultados y dice que los archivos se borraron

#### Scenario: Valor por defecto

- **WHEN** nadie ha fijado la conservación
- **THEN** ningún archivo ni log se borra por antigüedad

### Requirement: Reportes que se abren

El sistema SHALL abrir en el navegador los reportes HTML de una ejecución, sueltos o dentro de un ZIP, a quien tenga sesión. La página MUST quedar aislada: sin acceso a la sesión, a la API ni al almacenamiento de Qualnexa. Su dirección SHALL servir solo para ese reporte y caducar. SHALL cargar estilos, scripts, fuentes e imágenes de bibliotecas públicas conocidas, y MUST NOT hacer peticiones a otros sitios.

#### Scenario: Reporte con estilos de internet

- **WHEN** se abre un reporte de ExtentReports, que enlaza sus estilos en jsDelivr
- **THEN** se ve con su diseño

#### Scenario: Reporte de Karate en un ZIP

- **WHEN** un usuario con sesión pulsa "HTML report" en una ejecución con `karate-reports.zip`
- **THEN** se abre la primera página del reporte y sus enlaces a cada feature funcionan

#### Scenario: Reporte que intenta usar la sesión

- **WHEN** un script del reporte llama a la API de Qualnexa
- **THEN** el navegador lo bloquea

#### Scenario: Dirección caducada o alterada

- **WHEN** se abre la dirección de un reporte caducada, o con otro reporte o ejecución
- **THEN** la caducada vuelve a pedir la sesión y la alterada responde 404

#### Scenario: Archivo sin reporte

- **WHEN** el ZIP no contiene páginas HTML o está dañado
- **THEN** se explica que no hay reporte y el archivo sigue pudiéndose descargar
