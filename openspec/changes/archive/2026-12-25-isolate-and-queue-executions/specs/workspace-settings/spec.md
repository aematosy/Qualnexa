## ADDED Requirements

### Requirement: Valores en vigor del servidor

El resumen de Settings SHALL informar de los valores que el backend aplica en ese momento: versión, duración de la sesión, límite de tiempo, espera antes de forzar una parada, ejecuciones simultáneas y si el almacenamiento admite escritura. MUST NOT mostrar un límite que no se aplica.

#### Scenario: Límite de ejecuciones configurado

- **WHEN** el backend arranca con `QUALNEXA_MAX_CONCURRENT_EXECUTIONS=4`
- **THEN** Settings → Execution muestra hasta 4 ejecuciones simultáneas
