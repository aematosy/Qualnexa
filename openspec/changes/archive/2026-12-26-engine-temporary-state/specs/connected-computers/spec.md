## ADDED Requirements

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
