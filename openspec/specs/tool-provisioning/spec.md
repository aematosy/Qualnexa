# tool-provisioning Specification

## Purpose

Definir cómo obtiene Qualnexa lo que un proyecto necesita para ejecutarse y el equipo no tiene, sin instalarlo en él.

## Requirements

### Requirement: Herramientas que faltan

Al ejecutar, el sistema SHALL usar la herramienta instalada si le sirve al proyecto. Si falta, SHALL obtener Java, Maven, Gradle, Node.js, pnpm, Yarn o Python de su distribución oficial, comprobar su integridad y conservarla en una carpeta de Qualnexa para las siguientes ejecuciones. MUST NOT cambiar lo instalado en el equipo.

#### Scenario: Equipo sin Maven

- **WHEN** se ejecuta un proyecto Maven sin wrapper en un equipo sin Maven
- **THEN** se descarga, la ejecución lo usa y la siguiente no vuelve a descargarlo

#### Scenario: Versión de Node.js distinta

- **WHEN** el proyecto declara Node.js 22 y el equipo tiene otra versión que no la cumple
- **THEN** la ejecución corre con Node.js 22 y el del equipo no cambia

#### Scenario: Archivo alterado

- **WHEN** lo descargado no coincide con la suma publicada
- **THEN** no se usa y la ejecución termina en `ERROR` explicándolo

#### Scenario: Desactivado

- **WHEN** `QUALNEXA_AUTO_TOOLS` es `false`
- **THEN** solo se usa lo instalado

### Requirement: Versión elegida para una ejecución

Al ejecutar en un equipo, el usuario SHALL poder elegir la versión de Java, Python o Node.js entre las instaladas y las que se pueden descargar. Una instalada SHALL usarse tal cual. Una descargada para probar MUST borrarse al terminar, con su entorno, salvo que sea la que declara el proyecto. Si no se consigue la elegida, la ejecución MUST terminar en `ERROR`, sin usar otra. Solo se aceptan números de versión.

#### Scenario: Versión instalada

- **WHEN** se elige Java 17 en un equipo que lo tiene y el proyecto declara 11
- **THEN** la ejecución corre con ese Java 17 y no se descarga nada

#### Scenario: Versión que falta

- **WHEN** se elige Java 25 en un equipo que no lo tiene
- **THEN** se descarga aparte, la ejecución corre con él y al terminar no queda en el equipo

### Requirement: Dependencias del proyecto

El sistema SHALL preparar las dependencias de los proyectos Pytest en un entorno virtual propio, fuera de su carpeta, y rehacerlo cuando cambian los archivos que las declaran. SHALL respetar el `.venv` del proyecto si tiene Pytest. A los proyectos Playwright sin dependencias instaladas SHALL instalárselas en su `node_modules`, con sus navegadores, sin cambiar sus archivos de bloqueo. Con Custom Command MUST NOT instalar dependencias.

#### Scenario: Equipo sin Pytest

- **WHEN** se ejecuta un proyecto con `requirements.txt` en un equipo sin Python ni Pytest
- **THEN** los tests corren en un entorno con esas dependencias y la carpeta del proyecto no recibe ninguno

#### Scenario: Cambian las dependencias

- **WHEN** cambia `requirements.txt` después de una ejecución
- **THEN** la siguiente prepara el entorno de nuevo

### Requirement: Preparación visible

La preparación SHALL formar parte de la ejecución: su salida va al log, la página indica que se están preparando las herramientas y se puede detener. Si falla y no hay nada instalado que sirva, la ejecución MUST terminar en `ERROR` con el motivo, sin lanzar los tests.

#### Scenario: Detener durante una descarga

- **WHEN** el usuario detiene la ejecución mientras se descarga una herramienta
- **THEN** termina en `CANCELLED` y no queda ninguna descarga a medias

#### Scenario: Sin conexión

- **WHEN** falta Maven y no hay conexión
- **THEN** la ejecución termina en `ERROR` nombrando el sitio al que no se pudo llegar

### Requirement: Certificados del sistema en Java

Al ejecutar un proyecto Maven o Gradle, Java SHALL confiar en los certificados en los que confía el sistema, además de los suyos. La comprobación de certificados MUST NOT desactivarse, y MUST NOT modificarse la instalación de Java ni el proyecto. Si ya se indicó un almacén en `JAVA_TOOL_OPTIONS`, SHALL respetarse.

#### Scenario: Red que inspecciona el tráfico

- **WHEN** el certificado de la red está en el sistema pero no en Java, y se ejecuta un proyecto de API
- **THEN** los tests llegan al servicio sin configurar nada en el proyecto
