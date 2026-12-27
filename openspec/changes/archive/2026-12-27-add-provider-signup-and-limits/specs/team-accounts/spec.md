## MODIFIED Requirements

### Requirement: Acceso con Google y GitHub

El sistema SHALL permitir iniciar sesión con Google y con GitHub cuando estén configurados, con un `state` aleatorio que MUST comprobarse en el callback; si falta o es distinto, MUST rechazarse sin crear sesión. Solo se SHALL aceptar un email verificado. La cuenta se SHALL reconocer por el identificador del proveedor. Una cuenta en uso con el mismo email MUST NOT unirse sola; una sin activar SHALL activarse y perder su contraseña.

#### Scenario: Callback con state manipulado

- **WHEN** llega al callback de Google un `code` con un `state` que no coincide con el del inicio del flujo
- **THEN** no se crea sesión y se vuelve a la pantalla de login con un error

#### Scenario: Vincular con cuenta existente

- **WHEN** alguien entra con Google por primera vez y su email ya tiene una cuenta activa
- **THEN** no se une ni se crea otra, y se le pide entrar como siempre y conectar Google en su perfil

#### Scenario: Respuesta repetida

- **WHEN** la respuesta del proveedor llega dos veces a la vez
- **THEN** se crea una sola cuenta con un solo espacio

#### Scenario: Proveedor sin configurar

- **WHEN** GitHub no tiene credenciales configuradas
- **THEN** la pantalla de login no muestra el botón de GitHub y su inicio de flujo responde 404

### Requirement: Política de registro

El sistema SHALL permitir crear una cuenta nueva solo si se cumple una de estas condiciones: no existe ningún usuario (y, si `QUALNEXA_ADMIN_EMAILS` está definido, el email figura en esa lista); el email tiene una invitación pendiente; su dominio está en `QUALNEXA_ALLOWED_DOMAINS`; o `QUALNEXA_OPEN_SIGNUP` es `true`. En otro caso MUST responder 403. Si solo lo permite el registro abierto y hay Google o GitHub, MUST NOT aceptar contraseña.

#### Scenario: Primer usuario

- **WHEN** se registra el primer usuario de una instalación sin usuarios
- **THEN** su cuenta se crea con rol `ADMIN` y como dueña de la instalación

#### Scenario: Email no autorizado

- **WHEN** ya existen usuarios y alguien sin invitación, de un dominio no permitido y con el registro abierto desactivado, intenta registrarse o entrar con Google
- **THEN** la respuesta es 403 y no se crea ninguna cuenta

#### Scenario: Dominio permitido

- **WHEN** `QUALNEXA_ALLOWED_DOMAINS=empresa.com` y `luis@empresa.com` entra con Google por primera vez
- **THEN** se crea su cuenta con un espacio propio, sin ver el de nadie más

#### Scenario: Registro abierto

- **WHEN** el registro está abierto, GitHub está configurado y llega una persona nueva
- **THEN** la pantalla ofrece solo los proveedores, y un registro con contraseña recibe 403

### Requirement: Invitaciones

Un `ADMIN` SHALL poder invitar a un email con un espacio propio (por defecto) o a compartir el suyo con un rol; el sistema SHALL enviar un correo con un enlace de un solo uso que caduca a los 7 días, y SHALL permitir listar, reenviar y cancelar invitaciones pendientes. Al aceptarla, con contraseña o con Google/GitHub desde su enlace, aunque el email sea otro, la cuenta se SHALL crear ya verificada, según lo elegido.

#### Scenario: Aceptar con contraseña

- **WHEN** el invitado abre el enlace, pone su nombre y una contraseña
- **THEN** su cuenta se crea verificada, se inicia su sesión y la invitación deja de estar pendiente

#### Scenario: Aceptar con un proveedor

- **WHEN** el invitado abre el enlace y continúa con GitHub, cuyo email es distinto al invitado
- **THEN** se crea su cuenta según lo elegido y el enlace no sirve otra vez

#### Scenario: Invitación cancelada o caducada

- **WHEN** se abre el enlace de una invitación cancelada, usada o caducada
- **THEN** se muestra que la invitación no es válida y no se crea ninguna cuenta

#### Scenario: Con espacio propio

- **WHEN** se acepta una invitación con espacio propio
- **THEN** la persona entra a un espacio vacío y no ve nada de quien la invitó

#### Scenario: Compartir el espacio

- **WHEN** se acepta una invitación para compartir
- **THEN** la persona ve los proyectos de ese espacio con el rol elegido

### Requirement: Perfil propio

Cada usuario SHALL poder cambiar su nombre, cambiar su contraseña (indicando la actual si ya tenía una), conectar y desconectar Google y GitHub, y cerrar todas sus demás sesiones. MUST NOT poder quitar su única forma de entrar ni conectar una identidad de otra cuenta.

#### Scenario: Cambiar la contraseña

- **WHEN** un usuario cambia su contraseña indicando la actual correctamente
- **THEN** la nueva contraseña sirve para entrar y sus demás sesiones se cierran

#### Scenario: Contraseña actual incorrecta

- **WHEN** la contraseña actual indicada no es correcta
- **THEN** la respuesta es 400 y la contraseña no cambia

#### Scenario: Conectar un proveedor

- **WHEN** un usuario con sesión conecta GitHub desde su perfil
- **THEN** en adelante entra a la misma cuenta con GitHub

#### Scenario: Única forma de entrar

- **WHEN** un usuario sin contraseña intenta desconectar su único proveedor
- **THEN** la respuesta es 409 y sigue conectado
