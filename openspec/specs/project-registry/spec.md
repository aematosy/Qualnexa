# project-registry Specification

## Purpose

Definir cómo Qualnexa registra los proyectos de automatización, cómo los identifica de forma estable y cómo conserva los proyectos y sus preferencias de ejecución entre reinicios.

## Requirements

### Requirement: Identidad estable por ubicación

El sistema SHALL identificar cada proyecto registrado por la ubicación de su código. Volver a registrar un proyecto con una ubicación ya registrada MUST conservar su `id` y reemplazar su manifest con el resultado de la nueva inspección, de modo que su histórico de ejecuciones y sus preferencias sigan asociados.

#### Scenario: Re-registrar la misma ubicación

- **WHEN** se inspecciona de nuevo un proyecto cuya ubicación ya está registrada
- **THEN** el proyecto mantiene el mismo `id` y su manifest refleja la nueva inspección

#### Scenario: Registrar una ubicación nueva

- **WHEN** se inspecciona un proyecto en una ubicación no registrada
- **THEN** el sistema crea un proyecto con un `id` nuevo

### Requirement: Persistencia de proyectos

Los proyectos registrados SHALL guardarse en almacenamiento persistente al registrarse y MUST seguir disponibles (`GET /api/projects`) después de reiniciar el backend.

#### Scenario: Proyectos tras un reinicio

- **WHEN** el backend se reinicia después de registrar proyectos
- **THEN** `GET /api/projects` devuelve los mismos proyectos con los mismos `id`

### Requirement: Persistencia de preferencias de ejecución

Las preferencias de ejecución de un proyecto (Custom Command y JDK fijada) SHALL guardarse en almacenamiento persistente y MUST seguir aplicándose después de reiniciar el backend.

#### Scenario: Custom Command tras un reinicio

- **WHEN** un proyecto tiene un Custom Command configurado y el backend se reinicia
- **THEN** `GET /api/projects/:id/execution-preferences` devuelve el mismo Custom Command y las nuevas ejecuciones lo usan

### Requirement: Ubicación de los datos

El sistema SHALL guardar sus datos persistentes en un directorio configurable mediante la variable de entorno `QUALNEXA_DATA_DIR`, por defecto `backend/.data/`. Si el almacenamiento no puede abrirse, el backend MUST no arrancar y MUST registrar la causa, en lugar de funcionar sin persistencia en silencio.

#### Scenario: Directorio de datos configurado

- **WHEN** el backend arranca con `QUALNEXA_DATA_DIR` definido
- **THEN** proyectos, preferencias, ejecuciones y artifacts se guardan bajo ese directorio

#### Scenario: Almacenamiento no disponible

- **WHEN** el directorio de datos no se puede crear o el almacenamiento no se puede abrir
- **THEN** el backend termina al arrancar con un error que indica la ruta y la causa
