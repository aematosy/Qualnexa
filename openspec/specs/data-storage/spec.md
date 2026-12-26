# data-storage Specification

## Purpose

Define dónde guarda Qualnexa sus datos (un servidor PostgreSQL o una base embebida que no se instala aparte), cómo evoluciona el esquema y qué ocurre cuando la base falla o llegan peticiones a la vez.

## Requirements

### Requirement: Elección de la base de datos

El sistema SHALL guardar sus datos en PostgreSQL. Con `DATABASE_URL` definida SHALL usar ese servidor; sin ella SHALL usar una base embebida que no requiere instalar nada aparte. La API MUST comportarse igual con ambas.

#### Scenario: Desarrollo local

- **WHEN** el backend arranca sin `DATABASE_URL`
- **THEN** crea o abre la base embebida y funciona sin ningún servicio adicional

#### Scenario: Servidor en la nube

- **WHEN** el backend arranca con `DATABASE_URL` y se registra una cuenta
- **THEN** la cuenta sigue disponible tras redesplegar el backend en un disco vacío

### Requirement: Credenciales de la base de datos

La cadena de conexión SHALL leerse solo del entorno y MUST NOT aparecer en logs, respuestas ni Settings. La conexión a un servidor remoto MUST usar TLS con certificado verificado. Con `DATABASE_URL` definida, el backend MUST no arrancar sin `QUALNEXA_SECRET_KEY`.

#### Scenario: Contraseña incorrecta

- **WHEN** el servidor rechaza la conexión al arrancar
- **THEN** el backend termina con la causa y sin mostrar la contraseña

#### Scenario: Falta la clave maestra

- **WHEN** hay `DATABASE_URL` pero no `QUALNEXA_SECRET_KEY`
- **THEN** el backend no arranca e indica qué variable falta

### Requirement: Migraciones del esquema

Al arrancar, el sistema SHALL aplicar las migraciones pendientes, cada una completa o ninguna. Dos arranques simultáneos MUST NOT aplicar la misma migración dos veces.

#### Scenario: Migración fallida

- **WHEN** una migración falla a medias
- **THEN** el esquema queda como estaba antes de ella y el backend no arranca

### Requirement: Importación de una instalación anterior

El backend MUST NOT usar SQLite. Un comando aparte SHALL copiar a PostgreSQL todo el contenido de un `qualnexa.db` anterior, completo o nada, y MUST NOT modificar ese archivo ni mezclarlo con datos existentes. Si existe ese archivo y no hay cuentas, el backend SHALL avisarlo en el log.

#### Scenario: Cuenta existente

- **WHEN** se ejecuta el comando con una cuenta en `qualnexa.db` y se arranca el backend
- **THEN** la persona entra con su mismo correo y contraseña

#### Scenario: Archivo dañado

- **WHEN** `qualnexa.db` no se puede leer completo
- **THEN** no se importa nada y el comando indica la causa

#### Scenario: Destino con datos

- **WHEN** se ejecuta el comando sobre una base que ya tiene datos
- **THEN** no se importa nada

### Requirement: Base embebida de un solo proceso

La base embebida SHALL admitir un único backend a la vez, y MUST poder abrirse tras un cierre brusco sin intervención. SHALL funcionar en macOS, Linux y Windows.

#### Scenario: Segundo backend

- **WHEN** arranca otro backend con el mismo directorio de datos
- **THEN** el segundo termina indicando que el directorio está en uso y el primero sigue funcionando

#### Scenario: Cierre brusco

- **WHEN** el proceso del backend se mata y se vuelve a arrancar
- **THEN** abre la misma base con lo que se había confirmado

### Requirement: Base de datos no disponible

Si la base deja de responder con el backend en marcha, las peticiones que la necesitan SHALL recibir 503 con un mensaje claro, y MUST NOT mostrarse como resultados vacíos ni como sesión caducada. El servicio SHALL recuperarse sin reiniciarse.

#### Scenario: Corte temporal

- **WHEN** la base no responde durante un minuto y luego vuelve
- **THEN** las peticiones reciben 503 durante el corte y después funcionan con la misma sesión

#### Scenario: Corte durante una ejecución

- **WHEN** la base deja de responder mientras corren unos tests y vuelve después
- **THEN** la ejecución termina con su resultado y su log completos

### Requirement: Operaciones simultáneas

Las operaciones que solo pueden ocurrir una vez SHALL garantizarse en la base de datos aunque lleguen a la vez: el alta del primer `ADMIN`, el uso de un token de un solo uso y la publicación con un mismo `externalId`. El estado final de una Execution MUST NOT volver a un estado anterior.

#### Scenario: Dos primeros registros

- **WHEN** dos personas registran a la vez la primera cuenta
- **THEN** solo una queda como `ADMIN`

#### Scenario: Token usado dos veces

- **WHEN** llegan a la vez dos peticiones con el mismo token de un solo uso
- **THEN** solo una tiene efecto
