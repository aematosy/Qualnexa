## MODIFIED Requirements

### Requirement: Movimiento discreto

Las animaciones SHALL ser perceptibles, ejecutarse una vez al aparecer el contenido y no retrasar la interacción; solo las ilustraciones y el trabajo en curso SHALL moverse de forma continua. MUST NOT añadir librerías de animación ni mostrar cifras intermedias que no sean reales. Con la preferencia de reducir movimiento del sistema, la interfaz SHALL mostrarse sin animaciones.

#### Scenario: Reducir movimiento

- **WHEN** el sistema tiene activada la reducción de movimiento
- **THEN** el contenido aparece directamente en su estado final

## ADDED Requirements

### Requirement: Pantallas sin datos

Projects y Dashboard sin datos SHALL explicar el siguiente paso y ofrecer la acción para darlo. Sus ilustraciones MUST NOT mostrar cifras ni resultados que parezcan reales.

#### Scenario: Espacio de trabajo nuevo

- **WHEN** se abre Projects sin ningún proyecto registrado
- **THEN** se ven los primeros pasos y un botón para añadir un proyecto
