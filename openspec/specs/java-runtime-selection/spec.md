# java-runtime-selection Specification

## Purpose

Definir con qué JDK se ejecuta cada proyecto Java en Qualnexa y cómo se detectan las JDKs instaladas en la máquina, sin modificar nunca la configuración de Java del sistema.

## Requirements

### Requirement: Detección de JDKs instaladas

El sistema SHALL listar las JDKs instaladas (`GET /api/environment/jdks`) con ruta, versión, versión mayor, proveedor y si es la JDK por defecto. La JDK por defecto MUST ser la que usarían las herramientas de build sin Qualnexa (el `JAVA_HOME` heredado o, si no hay, la del sistema operativo). Cada instalación MUST aparecer una sola vez, con una ruta estable si el gestor de paquetes la ofrece.

#### Scenario: JAVA_HOME heredado

- **WHEN** el backend arranca con `JAVA_HOME` apuntando a una JDK válida
- **THEN** esa JDK aparece marcada como JDK por defecto

#### Scenario: Alias que apuntan a la misma JDK

- **WHEN** varias rutas del gestor de paquetes apuntan a la misma instalación de JDK
- **THEN** la lista muestra esa JDK una sola vez, con la ruta cuyo nombre indica su versión real

#### Scenario: Lanzador del sistema en macOS

- **WHEN** el `java` del PATH es el lanzador de macOS (`/usr/bin/java`)
- **THEN** la JDK por defecto es la instalación real que usa ese lanzador, no `/usr`

### Requirement: Elección automática de la JDK por proyecto

Para un proyecto que declara una versión de Java, el sistema SHALL elegir la JDK al crear el plan con este orden: (1) la JDK fijada por el usuario en las preferencias del proyecto; (2) una JDK instalada con la misma versión mayor, prefiriendo la JDK por defecto si coincide; (3) la JDK instalada más cercana con versión mayor superior; (4) la JDK por defecto del sistema. La ejecución MUST correr con la JDK elegida en el plan, y el sistema MUST NOT modificar la configuración de Java del sistema.

#### Scenario: JDK exacta instalada

- **WHEN** el proyecto declara Java 21 y hay una JDK 21 instalada
- **THEN** la ejecución corre con esa JDK 21 y el check `java-runtime` es `PASS`

#### Scenario: Solo hay una JDK más nueva

- **WHEN** el proyecto declara Java 11, no hay JDK 11 y la más cercana superior es la 17
- **THEN** la ejecución corre con la JDK 17 y el check `java-runtime` es `WARNING` recomendando instalar la JDK 11

#### Scenario: Ninguna JDK compatible

- **WHEN** el proyecto declara una versión mayor que todas las JDKs instaladas
- **THEN** la ejecución corre con la JDK por defecto y el check `java-runtime` es `WARNING` recomendando instalar esa versión

#### Scenario: JDK fijada por el usuario

- **WHEN** el usuario fijó una JDK en las preferencias del proyecto
- **THEN** la ejecución corre con esa JDK aunque no coincida con la versión declarada

#### Scenario: JDK fijada más antigua que la requerida

- **WHEN** la JDK fijada tiene una versión mayor inferior a la que declara el proyecto
- **THEN** el check `java-runtime` es `WARNING` indicando que es más antigua que la requerida

#### Scenario: JDK fijada que ya no existe

- **WHEN** la ruta de la JDK fijada no está entre las JDKs instaladas
- **THEN** el check `java-runtime` es `WARNING` pidiendo elegir otra JDK

### Requirement: Versión de Java declarada por el proyecto

Al inspeccionar un proyecto, el sistema SHALL detectar la versión de Java declarada, en este orden de prioridad: `.java-version`, `.tool-versions`, `pom.xml` (`maven.compiler.release`, `maven.compiler.source`, `java.version`) y build de Gradle (`JavaLanguageVersion.of`, `sourceCompatibility`). La versión MUST interpretarse por su número mayor, incluida la numeración antigua `1.x` (por ejemplo, `1.8` es Java 8).

#### Scenario: Numeración antigua

- **WHEN** el `pom.xml` declara `java.version` igual a `1.8`
- **THEN** el proyecto requiere Java 8

#### Scenario: Proyecto sin versión declarada

- **WHEN** el proyecto no declara ninguna versión de Java
- **THEN** el plan no incluye el check `java-runtime` y la ejecución usa la JDK por defecto
