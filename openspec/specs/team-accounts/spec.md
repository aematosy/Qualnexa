# team-accounts Specification

## Purpose

Identificar a quién usa Qualnexa y controlar qué puede hacer: cuentas persistentes con acceso por email y contraseña o por Google y GitHub, roles de equipo, invitaciones y una API que solo responde a sesiones válidas.

## Requirements

### Requirement: Cuentas persistentes

El sistema SHALL guardar de forma persistente los usuarios, sus identidades externas y sus sesiones, de modo que sobrevivan a un reinicio del backend. Las contraseñas MUST guardarse solo como hash bcrypt, y los identificadores de sesión y los tokens de verificación, invitación y restablecimiento solo como hash; ninguno de esos valores MUST aparecer en logs ni en respuestas, salvo en el correo o la cookie a los que van destinados y, el de una invitación, en la respuesta a quien invita.

#### Scenario: Sesión tras reiniciar

- **WHEN** un usuario inicia sesión y el backend se reinicia
- **THEN** su sesión sigue siendo válida y `GET /api/auth/me` devuelve su cuenta

#### Scenario: Sesión caducada

- **WHEN** una sesión supera su duración configurada (14 días por defecto) sin usarse
- **THEN** las peticiones con esa cookie reciben 401

### Requirement: API protegida por sesión

Toda ruta `/api/*` SHALL exigir una sesión válida de un usuario activo y verificado, y MUST responder 401 sin ejecutar la acción en caso contrario, salvo las rutas públicas definidas en "Rutas públicas de la API".

#### Scenario: Petición sin sesión

- **WHEN** se llama a `GET /api/projects` sin cookie de sesión
- **THEN** la respuesta es 401 y no se devuelve ningún proyecto

#### Scenario: Ingesta con token sin sesión

- **WHEN** un pipeline publica en `POST /api/ingest/v1/executions` con un token de ingesta válido y sin cookie
- **THEN** la publicación se acepta como antes

#### Scenario: Interfaz sin sesión

- **WHEN** se abre Qualnexa sin sesión en la ruta raíz
- **THEN** se muestra la landing pública y no se muestran datos de proyectos ni ejecuciones

#### Scenario: Sesión caducada en la interfaz

- **WHEN** una sesión caduca mientras se usa, o se abre `#/login` sin sesión
- **THEN** se muestra la pantalla de inicio de sesión y no se muestran datos de proyectos ni ejecuciones

### Requirement: Rutas públicas de la API

Solo SHALL quedar exentas de sesión las rutas de autenticación (login, registro, verificación, OAuth, invitaciones, restablecimiento, `me`, logout), la ingesta autenticada con token de ingesta, la descarga del script de publicación y, fuera de producción, el buzón de desarrollo. El backend SHALL aceptar peticiones con credenciales solo desde el origen configurado del frontend.

#### Scenario: Origen no permitido

- **WHEN** una página de otro origen hace una petición con credenciales a la API
- **THEN** el backend no la autoriza por CORS

#### Scenario: Buzón en producción

- **WHEN** el backend corre en producción
- **THEN** el buzón de desarrollo no existe

### Requirement: Acceso con email y contraseña

El sistema SHALL permitir registrarse con nombre, email y contraseña (mínimo 10 caracteres) y SHALL enviar un correo con un enlace de activación de un solo uso que caduca a los 7 días; una cuenta sin activar MUST NOT poder iniciar sesión. Los intentos de login y registro SHALL limitarse por email (5 cada 15 minutos). Un login fallido MUST NOT revelar si el email existe.

#### Scenario: Registro y activación

- **WHEN** alguien autorizado se registra y abre el enlace del correo de activación
- **THEN** la cuenta queda verificada, se inicia su sesión y entra en Qualnexa

#### Scenario: Login sin activar

- **WHEN** una cuenta sin activar intenta iniciar sesión con la contraseña correcta
- **THEN** la respuesta es 403 indicando que debe activar su email, con opción de reenviar el correo

#### Scenario: Correo en desarrollo

- **WHEN** no hay proveedor de correo configurado y el backend no está en producción
- **THEN** el correo se guarda en el buzón de desarrollo en vez de enviarse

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

### Requirement: Restablecer contraseña

El sistema SHALL permitir pedir un enlace de restablecimiento para una cuenta con contraseña; el enlace SHALL ser de un solo uso y caducar en 1 hora, y al usarlo SHALL cerrar todas las sesiones de esa cuenta. La petición MUST responder igual exista o no el email.

#### Scenario: Restablecer

- **WHEN** un usuario pide restablecer su contraseña, abre el enlace y pone una nueva
- **THEN** puede entrar con la nueva contraseña y sus sesiones anteriores dejan de valer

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
