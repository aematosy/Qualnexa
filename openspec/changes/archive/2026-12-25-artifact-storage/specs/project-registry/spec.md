## MODIFIED Requirements

### Requirement: Ubicación de los datos

Sin `DATABASE_URL`, la base de datos embebida y, sin un almacén S3, los artifacts y logs archivados SHALL guardarse en un directorio configurable mediante la variable de entorno `QUALNEXA_DATA_DIR`, por defecto `backend/.data/`. Si el almacenamiento no puede abrirse, el backend MUST no arrancar y MUST registrar la causa, en lugar de funcionar sin persistencia en silencio.

#### Scenario: Directorio de datos configurado

- **WHEN** el backend arranca con `QUALNEXA_DATA_DIR` definido y sin `DATABASE_URL`
- **THEN** proyectos, preferencias, ejecuciones y artifacts se guardan bajo ese directorio

#### Scenario: Almacenamiento no disponible

- **WHEN** el directorio de datos no se puede crear o el almacenamiento no se puede abrir
- **THEN** el backend termina al arrancar con un error que indica la ruta y la causa
