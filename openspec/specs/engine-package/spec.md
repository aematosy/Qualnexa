# engine-package Specification

## Purpose

Motor de Qualnexa que se ejecuta sin Node.js ni Git instalados, base del futuro Qualnexa Agent: qué contiene, cómo se separa de los proyectos y cómo se comprueba.

## Requirements

### Requirement: Motor sin Node.js instalado

El motor SHALL distribuirse con el Node.js que necesita para macOS arm64 y x64, Windows x64 y Linux x64, y arrancar con un solo programa. Su comportamiento MUST ser el del ejecutor instalado: mismos tests, estados, resultados y archivos. Git MUST NOT ser necesario.

#### Scenario: Equipo sin Node.js

- **WHEN** se inicia el paquete en un equipo sin Node.js en el PATH
- **THEN** ejecuta los proyectos compartidos y entrega el mismo resultado que el ejecutor instalado

### Requirement: Node.js interno separado de los proyectos

El Node.js del paquete MUST NOT añadirse al PATH ni usarse para los proyectos: cada uno usa el suyo o el que Qualnexa le prepara. Las opciones de `NODE_OPTIONS` SHALL llegar a los proyectos sin afectar al motor. El motor SHALL confiar en los certificados del sistema.

#### Scenario: Proyecto de Playwright

- **WHEN** se ejecuta un proyecto que necesita Node.js
- **THEN** su comando usa el Node.js del proyecto y nunca el del paquete

#### Scenario: Red de empresa

- **WHEN** la red usa un certificado instalado en el sistema
- **THEN** el motor descarga las herramientas

### Requirement: Contenido conocido y repetible

El paquete SHALL contener solo los archivos que declara, con su SHA-256, y nunca claves, `.env` ni rutas de quien lo generó. El Node.js oficial MUST comprobarse contra un hash guardado en el repositorio. Generar de nuevo la misma versión en el mismo sistema SHALL dar los mismos archivos.

#### Scenario: Node.js alterado

- **WHEN** el Node.js descargado no coincide con el hash guardado
- **THEN** no se genera el paquete

### Requirement: Paquete sin ventanas

El paquete MUST NOT incluir la ventana para elegir carpeta del ejecutor instalado. Si Qualnexa la pide, el motor SHALL responder que esta versión no puede abrirla.

#### Scenario: Pedir una carpeta al paquete

- **WHEN** un `ADMIN` pide elegir una carpeta en un equipo que usa el paquete
- **THEN** la página muestra que esa versión no puede abrir la ventana

### Requirement: Contrato con el Agent

El motor SHALL atender al Agent con un JSON por línea en su entrada y salida estándar, cada uno con versión, identificador, tipo y fecha. MUST NOT abrir puertos, ni escribir en esa salida su log, ni la credencial en ningún sitio. Ante otra versión SHALL responder un error y terminar; ante un mensaje inválido, responder un error y seguir. Al cerrarse su entrada SHALL cancelar lo que ejecuta, contarlo y terminar.

#### Scenario: Otra versión

- **WHEN** el Agent saluda con otra versión del protocolo
- **THEN** el motor responde `PROTOCOL_MISMATCH` y termina

#### Scenario: Carpeta fuera de la autorizada

- **WHEN** se pide leer una carpeta que no está dentro de las elegidas
- **THEN** el motor la rechaza y no la lee
