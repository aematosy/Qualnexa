## MODIFIED Requirements

### Requirement: Política de registro

El sistema SHALL permitir crear una cuenta nueva (por cualquier método) solo si se cumple una de estas condiciones: no existe ningún usuario (y, si `QUALNEXA_ADMIN_EMAILS` está definido, el email figura en esa lista); el email tiene una invitación pendiente; su dominio está en `QUALNEXA_ALLOWED_DOMAINS`; o `QUALNEXA_OPEN_SIGNUP` es `true`. En otro caso MUST responder 403 indicando que se necesita una invitación.

#### Scenario: Primer usuario

- **WHEN** se registra el primer usuario de una instalación sin usuarios
- **THEN** su cuenta se crea con rol `ADMIN` y como dueña de la instalación

#### Scenario: Email no autorizado

- **WHEN** ya existen usuarios y alguien sin invitación, de un dominio no permitido y con el registro abierto desactivado, intenta registrarse o entrar con Google
- **THEN** la respuesta es 403 y no se crea ninguna cuenta

#### Scenario: Dominio permitido

- **WHEN** `QUALNEXA_ALLOWED_DOMAINS=empresa.com` y `luis@empresa.com` entra con Google por primera vez
- **THEN** se crea su cuenta con un espacio propio, sin ver el de nadie más

### Requirement: Roles

Cada usuario SHALL tener rol `ADMIN` o `MEMBER` en su espacio. Solo un `ADMIN` SHALL poder gestionar los usuarios, invitaciones y tokens de ese espacio; un `MEMBER` que lo intente MUST recibir 403. El sistema MUST impedir quitar el rol o desactivar al último `ADMIN` activo de un espacio. Un usuario desactivado MUST perder sus sesiones y no poder iniciar sesión.

#### Scenario: Member gestiona tokens

- **WHEN** un `MEMBER` intenta crear un token de ingesta
- **THEN** la respuesta es 403 y la interfaz no le muestra esa acción

#### Scenario: Último administrador

- **WHEN** el único `ADMIN` intenta cambiarse a `MEMBER` o desactivarse
- **THEN** la operación se rechaza explicando que debe quedar al menos un administrador

#### Scenario: Desactivar un usuario

- **WHEN** un `ADMIN` desactiva a un usuario con sesión abierta
- **THEN** la siguiente petición de ese usuario recibe 401

### Requirement: Invitaciones

Un `ADMIN` SHALL poder invitar a un email con un espacio propio (por defecto) o a compartir el suyo con un rol; el sistema SHALL enviar un correo con un enlace de un solo uso que caduca a los 7 días, y SHALL permitir listar, reenviar y cancelar invitaciones pendientes. Al aceptarla, con contraseña o con Google/GitHub usando ese email, la cuenta se SHALL crear ya verificada, según lo elegido.

#### Scenario: Aceptar con contraseña

- **WHEN** el invitado abre el enlace, pone su nombre y una contraseña
- **THEN** su cuenta se crea verificada, se inicia su sesión y la invitación deja de estar pendiente

#### Scenario: Invitación cancelada o caducada

- **WHEN** se abre el enlace de una invitación cancelada, usada o caducada
- **THEN** se muestra que la invitación no es válida y no se crea ninguna cuenta

#### Scenario: Con espacio propio

- **WHEN** se acepta una invitación con espacio propio
- **THEN** la persona entra a un espacio vacío y no ve nada de quien la invitó

#### Scenario: Compartir el espacio

- **WHEN** se acepta una invitación para compartir
- **THEN** la persona ve los proyectos de ese espacio con el rol elegido
