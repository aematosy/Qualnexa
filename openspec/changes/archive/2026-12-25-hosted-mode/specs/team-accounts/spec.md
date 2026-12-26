## ADDED Requirements

### Requirement: Enlace de invitación

Al invitar o reenviar, el sistema SHALL mostrar a quien administra el enlace de la invitación para copiarlo, una sola vez. Si el correo no se puede enviar, la invitación MUST conservarse y la interfaz MUST decir que hay que enviar el enlace a mano. El enlace MUST NOT guardarse ni aparecer en los logs.

#### Scenario: El correo no llega

- **WHEN** se invita a alguien y el proveedor de correo rechaza el envío
- **THEN** la invitación queda pendiente, se ve el motivo y el enlace copiado permite unirse

### Requirement: Sesión en toda dirección

La sesión y el origen SHALL comprobarse según la ruta que va a responder, no según el texto de la dirección. Ninguna forma de escribirla MUST permitir llegar a una ruta protegida sin sesión.

#### Scenario: Dirección codificada

- **WHEN** alguien sin sesión pide `/%61pi/projects`
- **THEN** recibe 401

## MODIFIED Requirements

### Requirement: Cuentas persistentes

El sistema SHALL guardar de forma persistente los usuarios, sus identidades externas y sus sesiones, de modo que sobrevivan a un reinicio del backend. Las contraseñas MUST guardarse solo como hash bcrypt, y los identificadores de sesión y los tokens de verificación, invitación y restablecimiento solo como hash; ninguno de esos valores MUST aparecer en logs ni en respuestas, salvo en el correo o la cookie a los que van destinados y, el de una invitación, en la respuesta a quien invita.

#### Scenario: Sesión tras reiniciar

- **WHEN** un usuario inicia sesión y el backend se reinicia
- **THEN** su sesión sigue siendo válida y `GET /api/auth/me` devuelve su cuenta

#### Scenario: Sesión caducada

- **WHEN** una sesión supera su duración configurada (14 días por defecto) sin usarse
- **THEN** las peticiones con esa cookie reciben 401
