# connected-computers Specification

## Purpose

Ejecutar los tests de una Qualnexa publicada en los equipos de sus usuarios: cómo se conectan, qué comparten, quién puede usarlos y qué pasa cuando se apagan.

## Requirements

### Requirement: Conectar un equipo

Un `ADMIN` SHALL poder conectar un equipo con un código de un solo uso que caduca a los 10 minutos. El equipo recibe un token propio del que el sistema MUST guardar solo el hash. Desconectarlo MUST invalidar el token, cerrar sus ejecuciones pendientes y conservar su histórico.

#### Scenario: Código usado

- **WHEN** alguien usa un código ya usado o caducado
- **THEN** se rechaza y no se conecta ningún equipo

#### Scenario: Volver a conectar

- **WHEN** un equipo desconectado se conecta de nuevo
- **THEN** sus proyectos conservan identidad e histórico

### Requirement: Qué comparte un equipo

Un equipo SHALL compartir solo los proyectos que su usuario indicó o que un `ADMIN` eligió, y de ellos solo el catálogo de tests y las herramientas que usan. Ese catálogo MUST NOT llevar rutas absolutas ni código fuente. Los cambios en sus tests SHALL aparecer sin intervención. El código de un test SHALL leerse en el equipo cuando alguien que puede ejecutarlo lo abre, y MUST NOT guardarse en Qualnexa.

#### Scenario: Ver el Gherkin de un proyecto de un equipo

- **WHEN** alguien que puede ejecutar el proyecto abre un scenario, también con una ejecución en marcha
- **THEN** ve su texto leído en ese momento de la carpeta, sin rutas absolutas

#### Scenario: Equipo que no responde

- **WHEN** el equipo está apagado, no responde o tiene un Agent anterior
- **THEN** la página dice cuál de las tres cosas ocurre

#### Scenario: Dejar de compartir

- **WHEN** el usuario deja de compartir una carpeta
- **THEN** su proyecto ya no se puede ejecutar y su histórico sigue visible

### Requirement: Ejecutar en un equipo

El sistema SHALL enviar al equipo solo la selección, el entorno y las versiones elegidas. El equipo MUST comprobarlos contra su código y construir el comando. Estado, salida, resultado y reportes SHALL verse como en una ejecución local. Un equipo MUST ejecutar una a la vez.

#### Scenario: Run desde la página

- **WHEN** alguien ejecuta una feature de un proyecto compartido
- **THEN** corre en ese equipo y su salida, resultado y reporte aparecen en Qualnexa

#### Scenario: Petición que no corresponde a su código

- **WHEN** llega una etiqueta que no existe en el proyecto o un entorno con forma de opción
- **THEN** no se inicia ningún proceso y la ejecución termina en `ERROR` con el motivo

### Requirement: Herramientas de un equipo

El sistema SHALL mostrar, desde el Dashboard y desde Settings → Computers, las versiones de Java, Python y Node.js de cada equipo y qué otras herramientas tiene. El equipo SHALL decirlo cuando se le pregunta, sin rutas. Con el equipo apagado SHALL verse lo último que dijo, si se conoce.

#### Scenario: Varias versiones de Java

- **WHEN** el equipo tiene Java 17 y 21
- **THEN** aparecen las dos y se indica cuál es la de por defecto

### Requirement: Equipo apagado o sin conexión

Una ejecución SHALL esperar en `QUEUED` mientras su equipo está apagado y poder cancelarse. Un corte de red MUST NOT perder ni repetir salida o resultados. Sin noticias durante 15 minutos, una ejecución `RUNNING` SHALL terminar en `ERROR`.

#### Scenario: Equipo apagado

- **WHEN** alguien ejecuta con el equipo apagado
- **THEN** se le avisa de que esperará y empieza cuando el equipo vuelve

#### Scenario: Cancelar

- **WHEN** alguien cancela una ejecución en curso
- **THEN** el equipo detiene su proceso y queda en `CANCELLED`

### Requirement: Quién puede ejecutar

Solo un `ADMIN` SHALL poder ejecutar o cancelar en un equipo, salvo que un `ADMIN` lo permita a los miembros para ese equipo. Un equipo MUST NOT poder leer ni cambiar ejecuciones de otro.

#### Scenario: Miembro sin permiso

- **WHEN** un `MEMBER` pide ejecutar en un equipo que no lo permite
- **THEN** recibe 403 y no se crea ninguna ejecución

### Requirement: Arranque con el equipo

El ejecutor SHALL instalarse al permitir la conexión o con un comando, y arrancar con la sesión del usuario en macOS, Linux y Windows, sin instalar otros programas. Otro comando MUST detenerlo y quitar el arranque. Su token MUST guardarse solo legible por su usuario.

#### Scenario: Reiniciar el equipo

- **WHEN** el usuario enciende su equipo e inicia sesión
- **THEN** el ejecutor se conecta sin abrir nada

### Requirement: Elegir proyectos desde la página

El usuario de un equipo SHALL poder autorizar una carpeta general. El equipo ofrece los proyectos con tests que hay en ella, con su nombre, framework y ruta desde esa carpeta. Un `ADMIN` SHALL poder añadir uno y dejar de compartirlo desde la página. El equipo MUST aceptar solo proyectos que él mismo ofreció.

#### Scenario: Añadir un proyecto

- **WHEN** un `ADMIN` elige uno de los proyectos encontrados con el equipo encendido
- **THEN** aparece en Projects y se puede ejecutar, sin tocar el equipo

#### Scenario: Equipo apagado

- **WHEN** el equipo está apagado
- **THEN** no se puede añadir y se explica que hay que encenderlo

### Requirement: Elegir la carpeta en el explorador de archivos

Un `ADMIN` SHALL poder pedir desde la página que un equipo conectado abra su explorador de archivos. Quien está delante elige la carpeta: con un proyecto se añade; con varios se ofrecen para elegir. La página MUST NOT enviar rutas ni recibir la ruta absoluta. Si no se puede leer o no tiene tests, SHALL explicarse.

#### Scenario: Carpeta de un proyecto

- **WHEN** un `ADMIN` pulsa elegir carpeta y elige la de un proyecto
- **THEN** el proyecto se añade y se abre en Qualnexa

#### Scenario: Ventana cerrada sin elegir

- **WHEN** se cierra la ventana o nadie responde en 5 minutos
- **THEN** no se añade nada y se puede volver a intentar

#### Scenario: Equipo ocupado o apagado

- **WHEN** el equipo está apagado o ejecutando tests
- **THEN** no se abre ninguna ventana y se dice el motivo

### Requirement: Permitir la conexión en el propio equipo

La Qualnexa local SHALL mostrar qué página pide ejecutar tests en el equipo y conectarlo solo cuando su usuario pulse Allow. El ejecutor SHALL quedar instalado y seguir trabajando con esa Qualnexa cerrada. La petición MUST aceptarse solo desde ese equipo y desde esa ventana, y el código MUST NOT enviarse ni registrarse en la dirección. Una Qualnexa publicada MUST NOT ofrecer esta ventana.

#### Scenario: Permitir

- **WHEN** el usuario pulsa Allow en su equipo
- **THEN** el equipo aparece conectado en la página y vuelve a conectarse al encenderlo

#### Scenario: Otra página lo intenta

- **WHEN** otra página web o un equipo de la red envía la petición
- **THEN** se rechaza y no se conecta nada

#### Scenario: Equipo ya conectado a otra Qualnexa

- **WHEN** el equipo trabaja para otra dirección
- **THEN** la ventana avisa de que dejará de hacerlo

### Requirement: Estado temporal en el equipo

Qualnexa SHALL ser la única fuente de verdad de las ejecuciones. El motor MUST NOT guardar su estado en disco. Los archivos de una ejecución SHALL borrarse cuando Qualnexa confirme que los tiene todos; si no, SHALL conservarse 7 días para diagnóstico, sin reenviarse. El motor MUST borrar solo carpetas propias dentro de su directorio, sin seguir enlaces.

#### Scenario: Resultado confirmado

- **WHEN** Qualnexa confirma el resultado y sus archivos
- **THEN** no queda nada de esa ejecución en el equipo

#### Scenario: Sin confirmación

- **WHEN** Qualnexa no confirma el resultado
- **THEN** los archivos quedan en el equipo y su registro dice dónde

### Requirement: Motor interrumpido

Si el motor muere durante una ejecución, sus procesos MUST detenerse y la ejecución SHALL terminar en `ERROR`, nunca con un resultado. El motor MUST NOT reanudarla ni repetirla: volver a ejecutar lo decide una persona.

#### Scenario: El motor muere y vuelve

- **WHEN** el motor muere en `RUNNING` y arranca de nuevo
- **THEN** la ejecución queda en `ERROR`, los tests no se repiten y la siguiente funciona

#### Scenario: Qualnexa entrega la misma ejecución

- **WHEN** el motor murió antes de avisar que empezaba y recibe la misma
- **THEN** responde `ERROR` y pide ejecutarla de nuevo

### Requirement: Una ejecución corre una sola vez

El `executionId` SHALL identificar un intento único. Antes de lanzar nada, el motor MUST anotarlo en disco de forma atómica y recordarlo 90 días. Si lo recibe otra vez MUST NOT ejecutar tests y SHALL responder `ERROR`, sin alterar un resultado ya recibido. Volver a ejecutar crea otro `executionId`.

#### Scenario: Entregada otra vez después de terminar

- **WHEN** Qualnexa entrega una ejecución que ya terminó en el equipo
- **THEN** no se lanza ningún proceso y el resultado anterior no cambia

#### Scenario: Se pierde la respuesta a un resultado

- **WHEN** Qualnexa guarda el resultado y la red cae antes de que el motor reciba la respuesta
- **THEN** el resultado queda una vez y el equipo conserva los archivos

### Requirement: Carpeta de una ejecución

Todo lo que una ejecución guarda en el equipo SHALL estar en `work/<executionId>/`, dentro del directorio de datos del motor.

#### Scenario: Después de una interrupción

- **WHEN** el motor muere a mitad de una ejecución
- **THEN** sus archivos quedan juntos en esa carpeta

### Requirement: Permitir el equipo de un Agent

Una solicitud SHALL durar 5 minutos, servir una sola vez y pertenecer al Agent que la hizo. Solo un administrador con sesión MUST poder permitirla, viendo antes nombre, sistema y versión. Permitir de nuevo un equipo conocido SHALL mantenerlo como el mismo, con una credencial nueva que anula la anterior.

#### Scenario: Reutilizar

- **WHEN** se permite una solicitud ya usada, caducada o inexistente
- **THEN** se rechaza y no cambia ningún equipo

#### Scenario: Sin permiso

- **WHEN** un miembro que no es administrador abre la solicitud
- **THEN** no puede permitirla

### Requirement: Presencia del Agent

Un equipo SHALL estar en línea solo con un heartbeat de los últimos 60 segundos, y desconectado en cuanto la app se cierra bien. El estado del motor MUST mostrarse aparte. Los heartbeats MUST NOT incluir carpetas ni proyectos, ni escribir en la base si nada cambió.

#### Scenario: Agent matado

- **WHEN** pasan 60 segundos sin heartbeat
- **THEN** el equipo figura desconectado, con cuándo se vio por última vez

#### Scenario: Motor muerto

- **WHEN** muere el motor con la app abierta
- **THEN** el equipo sigue en línea y su motor figura con error

### Requirement: Tabla de equipos

Settings → Computers SHALL mostrar equipo, sistema, versión del Agent, motor, estado, última vez visto y sus proyectos, y permitir añadir un proyecto y desconectar. MUST NOT pedir un comando. Un equipo con Agent desconectado MUST seguir visible como tal, y su credencial MUST dejar de valer al momento.

#### Scenario: Desconectar

- **WHEN** un administrador desconecta un equipo
- **THEN** su siguiente heartbeat se rechaza y la fila lo muestra desconectado

### Requirement: Proyectos de un equipo con Agent

Tras Allow, la página SHALL llevar a Add project para elegir la carpeta en ese equipo. Un equipo con Agent SHALL ofrecer lo mismo que cualquier otro: elegir carpeta, ejecutar, seguir el log, cancelar y recibir resultados y archivos. Sin equipos en línea, SHALL decir que se abra el Agent y mostrarlo solo cuando aparezca.

#### Scenario: Del Allow a la ejecución

- **WHEN** un administrador permite su equipo, elige una carpeta y ejecuta
- **THEN** los tests corren en ese equipo y su resultado queda en Qualnexa

#### Scenario: Motor parado

- **WHEN** se quiere elegir una carpeta en un equipo cuyo motor no funciona
- **THEN** la página dice que se pulse Retry en su Agent

### Requirement: Ejecución de un Agent interrumpido

Si muere el motor o se cierra el Agent con una ejecución en curso, esta MUST terminar al momento, sin esperar a que el equipo figure desconectado, y MUST NOT quedar ningún proceso suyo. Lo que esperaba en la cola SHALL seguir esperando.

#### Scenario: Motor muerto

- **WHEN** muere el motor durante una ejecución
- **THEN** queda en ERROR con el motivo

#### Scenario: Agent cerrado

- **WHEN** se cierra el Agent durante una ejecución
- **THEN** queda CANCELLED

### Requirement: Espacio de un equipo

Un equipo SHALL pertenecer al espacio de quien lo permitió y solo recibir ejecuciones de ese espacio. Si lo permite una cuenta de otro espacio, SHALL desconectarse del anterior, que conserva sus proyectos e histórico.

#### Scenario: El mismo equipo con otra cuenta

- **WHEN** una cuenta de otro espacio permite un equipo ya conectado
- **THEN** pasa a ese espacio y el anterior lo ve desconectado, con su histórico intacto
