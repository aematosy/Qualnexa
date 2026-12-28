# security-activity Specification

## Purpose

Saber quién entra, qué cambia y qué se rechaza en cada espacio, sin guardar secretos.

## Requirements

### Requirement: Registro de actividad

El sistema SHALL registrar accesos y accesos rechazados, cuentas creadas, invitaciones, cambios de acceso, de contraseña y de proveedores, equipos, claves de proyecto, ajustes y límites alcanzados. MUST NOT guardar contraseñas, tokens, valores de ajustes ni el email escrito en un acceso a una cuenta que no existe. SHALL conservarlos 90 días. Si no se puede registrar un acceso, el acceso MUST seguir funcionando.

#### Scenario: Cuenta desconocida

- **WHEN** alguien intenta entrar con un email sin cuenta
- **THEN** queda el rechazo y su motivo, sin el email ni la contraseña

#### Scenario: Límite repetido

- **WHEN** un pipeline insiste muchas veces con el límite alcanzado
- **THEN** se registra una vez por hora

### Requirement: Quién ve la actividad

Un `ADMIN` SHALL ver la actividad de su espacio, y MUST NOT ver la de otro. El dueño de la instalación SHALL ver además las cuentas creadas, los accesos rechazados y los límites alcanzados de los demás espacios, y MUST NOT ver ninguna otra actividad suya.

#### Scenario: Dos espacios

- **WHEN** una persona con su propio espacio abre la actividad
- **THEN** solo ve lo que ocurrió en su espacio

#### Scenario: Alta en otro espacio

- **WHEN** una persona nueva crea su cuenta y conecta un equipo
- **THEN** el dueño ve la cuenta creada, pero no el equipo

### Requirement: Actividad de las aplicaciones de IA

Cada llamada por MCP SHALL anotar persona, espacio, aplicación, operación, identificador pedido, permiso, resultado, duración, versión e identificador de la petición. También SHALL anotarse conectar, rechazar, desconectar y cambiar el acceso al código. MUST NOT guardar tokens, secretos, preguntas ni contenido. SHALL poder filtrarse por aplicación, operación y resultado.

#### Scenario: Código denegado

- **WHEN** una aplicación sin permiso pide el código de un test
- **THEN** la actividad muestra la aplicación, la operación, el test y Denied

#### Scenario: Insistencia

- **WHEN** una aplicación insiste tras alcanzar un límite
- **THEN** se anota una vez por minuto y regla

#### Scenario: Cambio de permisos

- **WHEN** la persona permite más o menos a una aplicación ya conectada
- **THEN** queda el cambio, con el permiso que se dio o se quitó
