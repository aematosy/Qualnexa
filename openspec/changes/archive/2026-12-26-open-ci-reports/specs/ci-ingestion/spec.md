## ADDED Requirements

### Requirement: Reporte HTML con la publicación

El script de publicación SHALL enviar con los resultados el reporte HTML del framework: la ruta de `QUALNEXA_ARTIFACT` o, sin ella, la primera carpeta habitual que exista; con `none` no envía ninguno. Un reporte ausente, demasiado grande o que no se pueda comprimir MUST NOT impedir publicar los resultados.

#### Scenario: Pipeline sin configurar

- **WHEN** un pipeline de Karate que solo indica sus XML termina con `target/karate-reports` generado
- **THEN** la ejecución queda con el reporte y se puede abrir

#### Scenario: Reporte demasiado grande

- **WHEN** el reporte no cabe en el límite de la publicación
- **THEN** se publican los resultados y el script dice por qué no envió el reporte

### Requirement: Detalle de los tests de Karate

Cuando se publica el reporte de Karate, cada test SHALL tomar de él su duración, etiquetas y pasos. Solo los pasos fallidos SHALL guardar su log, recortado.

#### Scenario: Tiempos reales

- **WHEN** el JUnit de Karate dice 0 s y su reporte 697 ms para un scenario
- **THEN** el test muestra 697 ms y sus pasos
