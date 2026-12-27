# private-spaces Specification

## Purpose

Que cada cuenta tenga su propio espacio, con sus proyectos, ejecuciones, análisis y ajustes, y que nadie vea ni cambie lo de otro espacio, tampoco el dueño de la instalación.

## Requirements

### Requirement: Espacio de cada cuenta

Cada cuenta SHALL pertenecer a un solo espacio. Una cuenta nueva SHALL empezar con un espacio propio y vacío y rol `ADMIN` en él, salvo que acepte una invitación para compartir el de otra persona.

#### Scenario: Cuenta nueva

- **WHEN** una persona crea su cuenta sin invitación para compartir
- **THEN** entra a un espacio sin proyectos ni ejecuciones, que administra ella

### Requirement: Datos separados

Proyectos, ejecuciones, logs, reportes, archivos, métricas, análisis, chats, equipos, tokens y avisos SHALL pertenecer a un espacio. Ninguna ruta, evento en vivo ni aplicación de IA conectada MUST mostrar, contar o cambiar lo de otro espacio.

#### Scenario: Listas y métricas

- **WHEN** dos cuentas de espacios distintos abren Projects, Dashboard y Reports
- **THEN** cada una ve solo sus proyectos y sus números

#### Scenario: Enlace ajeno

- **WHEN** una cuenta abre la dirección de una ejecución de otro espacio
- **THEN** la respuesta es 404, igual que si no existiera

#### Scenario: Aplicación de IA

- **WHEN** Claude, conectado por una cuenta, pide la lista de proyectos
- **THEN** recibe solo los del espacio de esa cuenta

### Requirement: Dueño de la instalación

La instalación SHALL tener al menos un dueño, que gestiona correo, acceso y almacenamiento. Serlo MUST NOT permitir ver proyectos, ejecuciones ni claves de otros espacios desde Qualnexa.

#### Scenario: Dueño ante un espacio ajeno

- **WHEN** el dueño pide un proyecto de otro espacio
- **THEN** la respuesta es 404

### Requirement: Datos anteriores

Al actualizar, el sistema SHALL llevar todo lo existente y las cuentas actuales a un mismo espacio inicial, sin borrar nada ni pedir que se conecte de nuevo un equipo o una aplicación.

#### Scenario: Primera actualización

- **WHEN** se actualiza una instalación con proyectos e histórico
- **THEN** sus cuentas ven lo mismo que antes
