## MODIFIED Requirements

### Requirement: Identidad estable por ubicación

El sistema SHALL identificar cada proyecto por la ubicación de su código dentro de su espacio. Volver a registrar una ubicación en el mismo espacio MUST conservar su `id` y reemplazar su manifest con la nueva inspección, de modo que histórico y preferencias sigan asociados. La misma ubicación en otro espacio SHALL ser otro proyecto.

#### Scenario: Re-registrar la misma ubicación

- **WHEN** se inspecciona de nuevo un proyecto cuya ubicación ya está registrada en el espacio
- **THEN** el proyecto mantiene el mismo `id` y su manifest refleja la nueva inspección

#### Scenario: Registrar una ubicación nueva

- **WHEN** se inspecciona un proyecto en una ubicación no registrada
- **THEN** el sistema crea un proyecto con un `id` nuevo

#### Scenario: Mismo repositorio en dos espacios

- **WHEN** dos cuentas de espacios distintos añaden el mismo repositorio de GitHub
- **THEN** cada una tiene su proyecto, con su propio histórico
