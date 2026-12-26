## ADDED Requirements

### Requirement: Permitir la conexión en el propio equipo

La Qualnexa local SHALL mostrar qué página pide ejecutar tests en el equipo y conectarlo solo cuando su usuario pulse Allow. El ejecutor SHALL quedar instalado y seguir trabajando con esa Qualnexa cerrada. La petición MUST aceptarse solo desde ese equipo y desde esa ventana, y el código MUST NOT enviarse ni registrarse en la dirección. Una Qualnexa publicada MUST NOT ofrecer esta ventana.

#### Scenario: Permitir

- **WHEN** el usuario pulsa Allow en su equipo
- **THEN** el equipo aparece conectado en la página y vuelve a conectarse al encenderlo

#### Scenario: Otra página lo intenta

- **WHEN** otra página web o un equipo de la red envía la petición
- **THEN** se rechaza y no se conecta nada

#### Scenario: Equipo ya conectado a otra Qualnexa

- **WHEN** el equipo trabaja para otra dirección
- **THEN** la ventana avisa de que dejará de hacerlo

## MODIFIED Requirements

### Requirement: Arranque con el equipo

El ejecutor SHALL instalarse al permitir la conexión o con un comando, y arrancar con la sesión del usuario en macOS, Linux y Windows, sin instalar otros programas. Otro comando MUST detenerlo y quitar el arranque. Su token MUST guardarse solo legible por su usuario.

#### Scenario: Reiniciar el equipo

- **WHEN** el usuario enciende su equipo e inicia sesión
- **THEN** el ejecutor se conecta sin abrir nada
