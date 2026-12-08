## ADDED Requirements

### Requirement: Re-análisis de un proyecto

El sistema SHALL permitir re-analizar un proyecto registrado (`POST /api/projects/:id/rescan`) a partir de la fuente guardada. El re-análisis MUST conservar el `id`, el nombre, el histórico de ejecuciones y las preferencias del proyecto, y MUST reemplazar su manifest con el resultado de la nueva inspección. La respuesta SHALL incluir el proyecto actualizado y un resumen de tests antes y después, añadidos y eliminados.

#### Scenario: Tests añadidos y eliminados

- **WHEN** un proyecto registrado por ruta local tenía 42 tests y el usuario añade 4 y borra 1 en la carpeta, y luego lo re-analiza
- **THEN** el proyecto mantiene su `id` y su nombre, su catálogo tiene 45 tests, y el resumen indica `42 → 45`, 4 añadidos y 1 eliminado

#### Scenario: Histórico y preferencias conservados

- **WHEN** se re-analiza un proyecto con ejecuciones previas y un Custom Command configurado
- **THEN** sus ejecuciones siguen apareciendo en su histórico y el Custom Command sigue aplicándose

#### Scenario: Ejecución en curso

- **WHEN** se re-analiza un proyecto mientras una de sus ejecuciones está `RUNNING`
- **THEN** la ejecución en curso continúa con el plan que ya tenía y las ejecuciones nuevas usan el catálogo actualizado

#### Scenario: La ruta ya no es accesible

- **WHEN** se re-analiza un proyecto cuya carpeta no existe, no es legible o está fuera de `ALLOWED_PROJECT_ROOTS`
- **THEN** el sistema responde con un error que indica la causa y el proyecto guardado no cambia

#### Scenario: Proyecto subido

- **WHEN** se pide re-analizar un proyecto `LOCAL_UPLOAD`
- **THEN** el sistema responde con un error que indica que hay que volver a subir el proyecto, y el proyecto no cambia

#### Scenario: Proyecto solo-CI

- **WHEN** se pide re-analizar un proyecto solo-CI
- **THEN** el sistema responde con un error que indica que el proyecto no tiene código que analizar

#### Scenario: Proyecto inexistente

- **WHEN** se pide re-analizar un `id` que no está registrado
- **THEN** el sistema responde 404

### Requirement: Fecha de la última inspección

Cada vez que el sistema inspecciona un proyecto, al registrarlo o al re-analizarlo, SHALL guardar en su manifest la fecha de esa inspección (`inspectedAt`). Los proyectos registrados antes de existir este campo MAY no tenerlo hasta su siguiente inspección.

#### Scenario: Registro y re-análisis

- **WHEN** se registra un proyecto y más tarde se re-analiza
- **THEN** `inspectedAt` refleja la fecha del re-análisis

### Requirement: Re-análisis desde la interfaz

La página de un proyecto SHALL mostrar la fecha de su última inspección, cuando se conoce, y un botón "Re-scan" que lanza el re-análisis, indica que está en curso, actualiza el catálogo mostrado y muestra el resumen de cambios. En proyectos subidos el botón MUST aparecer deshabilitado indicando que hay que volver a subirlos; en proyectos solo-CI MUST NOT aparecer. Si el re-análisis falla, la interfaz MUST mostrar el error y conservar el catálogo anterior.

#### Scenario: Re-scan correcto

- **WHEN** el usuario pulsa "Re-scan" en un proyecto registrado por ruta local
- **THEN** ve un indicador mientras dura, después el catálogo actualizado y un resumen como `42 → 45 tests · +4 · −1`

#### Scenario: Re-scan fallido

- **WHEN** el usuario pulsa "Re-scan" y la carpeta del proyecto ya no existe
- **THEN** la interfaz muestra el error y el catálogo anterior sigue visible
