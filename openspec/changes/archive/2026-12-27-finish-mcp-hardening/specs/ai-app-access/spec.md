## ADDED Requirements

### Requirement: Identidad de la aplicación

El MCP SHALL preferir CIMD y mantener DCR para clientes anteriores. El documento de CIMD MUST leerse solo de una dirección pública `https`, sin redirecciones y con tope de tamaño y tiempo. La pantalla de permiso MUST mostrar el dominio solo cuando está comprobado.

#### Scenario: Aplicación con CIMD

- **WHEN** una aplicación se presenta con la dirección de su documento
- **THEN** la persona ve su nombre y su dominio antes de permitir

#### Scenario: Aplicación sin CIMD

- **WHEN** una aplicación solo sabe registrarse por DCR
- **THEN** se conecta como antes, sin dominio

### Requirement: Una conexión por aplicación

Una persona SHALL tener una sola conexión por identidad de aplicación, con sus permisos, estado y último uso. Pedir más permisos MUST cambiar esa conexión, no crear otra. Lo que la persona permitió MUST conservarse, también al desconectar. Pasar de DCR a CIMD MUST NOT sumar permisos.

#### Scenario: Pedir más

- **WHEN** una aplicación conectada pide leer el código y la persona lo permite
- **THEN** sigue habiendo una fila, con el permiso nuevo y el cambio en su historial

#### Scenario: Vuelve con identidad comprobada

- **WHEN** una aplicación conectada por DCR vuelve con CIMD al mismo sitio
- **THEN** queda una fila con el historial de las dos

## MODIFIED Requirements

### Requirement: Código y carpetas en los resultados

El MCP SHALL entregar un resultado propio, con campos definidos, construido desde el dato guardado sin cambiarlo. Sin permiso para el código, MUST NOT entregar texto libre de errores, logs o análisis: solo hechos reconocidos. Carpetas de la computadora, variables, secretos, HTML e informes en bruto MUST NOT salir nunca. El código se pide por test del catálogo, nunca por ruta.

#### Scenario: Error con fragmento

- **WHEN** un fallo incluye las líneas del test que falló
- **THEN** la aplicación recibe qué pasó, los valores numéricos, el archivo y la línea, sin esas líneas

#### Scenario: Contenido que no se reconoce

- **WHEN** un error, un log o un análisis trae un texto que Qualnexa no reconoce
- **THEN** ese texto no sale, y se dice que hay algo sin detalle
