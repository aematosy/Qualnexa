## ADDED Requirements

### Requirement: Reportes que se abren

El sistema SHALL abrir en el navegador los reportes HTML de una ejecución, sueltos o dentro de un ZIP, a quien tenga sesión. La página MUST quedar aislada: sin acceso a la sesión, a la API ni al almacenamiento de Qualnexa. Su dirección SHALL servir solo para ese reporte y caducar.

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
