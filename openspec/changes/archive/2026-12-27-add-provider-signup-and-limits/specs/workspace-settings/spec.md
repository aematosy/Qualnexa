## MODIFIED Requirements

### Requirement: Configuración editable por administradores

Un `ADMIN` SHALL poder cambiar la IA, GitHub y los avisos de su espacio; solo el dueño de la instalación, el correo, el inicio de sesión, el acceso, los límites y el almacenamiento. Los cambios SHALL aplicarse sin reiniciar. Los demás MUST recibir 403. Solo se SHALL aceptar la lista cerrada de claves conocidas, validadas por tipo. Las claves de un espacio MUST NOT usarse en otro.

#### Scenario: Cambiar el proveedor de IA

- **WHEN** un `ADMIN` elige OpenAI, escribe el modelo y la clave y guarda
- **THEN** el siguiente análisis de IA usa OpenAI sin reiniciar el backend

#### Scenario: Valor inválido

- **WHEN** se guarda una duración de sesión de 0 días o un proveedor de IA desconocido
- **THEN** la respuesta es 400 y no cambia nada

#### Scenario: Clave de IA de otro espacio

- **WHEN** un espacio sin clave de IA pide un análisis y otro espacio sí tiene una
- **THEN** se pide poner una clave propia y no se usa la ajena
