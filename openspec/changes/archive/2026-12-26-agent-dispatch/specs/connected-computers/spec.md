## ADDED Requirements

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
