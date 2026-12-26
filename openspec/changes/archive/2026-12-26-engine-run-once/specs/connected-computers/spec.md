## ADDED Requirements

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
