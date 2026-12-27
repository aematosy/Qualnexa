# workspace-settings Specification

## Purpose

Permitir que un administrador configure Qualnexa desde la interfaz (proveedor de IA, correo, inicio de sesión y política de acceso) guardando las credenciales de forma segura y comprobando que funcionan.

## Requirements

### Requirement: Configuración editable por administradores

Un `ADMIN` SHALL poder cambiar la IA, GitHub y los avisos de su espacio; solo el dueño de la instalación, el correo, el inicio de sesión, el acceso, los límites y el almacenamiento. Los cambios SHALL aplicarse sin reiniciar. Los demás MUST recibir 403. Solo se SHALL aceptar la lista cerrada de claves conocidas, validadas por tipo. Las claves de un espacio MUST NOT usarse en otro.

#### Scenario: Cambiar el proveedor de IA

- **WHEN** un `ADMIN` elige OpenAI, escribe el modelo y la clave y guarda
- **THEN** el siguiente análisis de IA usa OpenAI sin reiniciar el backend

#### Scenario: Valor inválido

- **WHEN** se guarda una duración de sesión de 0 días o un proveedor de IA desconocido
- **THEN** la respuesta es 400 y no cambia nada

#### Scenario: Clave de IA de otro espacio

- **WHEN** un espacio sin clave de IA pide un análisis y otro espacio sí tiene una
- **THEN** se pide poner una clave propia y no se usa la ajena

### Requirement: Secretos protegidos

Las claves y secretos SHALL guardarse cifrados en reposo con una clave maestra que no está en la base de datos, y MUST NOT devolverse nunca al navegador ni escribirse en logs: la interfaz solo SHALL mostrar si están definidos y sus 4 últimos caracteres. Un secreto SHALL poder sustituirse o borrarse, pero no leerse.

#### Scenario: Leer la configuración

- **WHEN** un `ADMIN` abre la configuración de IA con una clave de OpenAI guardada
- **THEN** ve que la clave está definida y termina en `…a1b2`, y la respuesta de la API no contiene la clave completa

#### Scenario: Base de datos copiada

- **WHEN** alguien obtiene el archivo de la base de datos sin la clave maestra
- **THEN** no puede leer los secretos guardados

### Requirement: Precedencia de variables de entorno

Una variable de entorno definida para el backend SHALL prevalecer sobre el valor guardado desde la interfaz, y Settings SHALL mostrar ese ajuste como gestionado por el entorno y no editable.

#### Scenario: Clave fijada por entorno

- **WHEN** el backend arranca con `ANTHROPIC_API_KEY` definida
- **THEN** Settings muestra la clave de Anthropic como "set by environment" sin permitir editarla

### Requirement: Pruebas de conexión

Settings SHALL permitir probar la configuración: "Test connection" hace una llamada real mínima al proveedor de IA y muestra el modelo y la latencia o el error; "Send test email" envía un correo real (o al buzón de desarrollo) al email del administrador que prueba. Inicio de sesión con Google y GitHub SHALL mostrar la URL de callback que hay que registrar en el proveedor.

#### Scenario: Probar la IA

- **WHEN** un `ADMIN` pulsa "Test connection" con Ollama configurado
- **THEN** ve que respondió el modelo `qwen3:14b` y cuánto tardó

#### Scenario: Clave de IA errónea

- **WHEN** la clave de OpenAI guardada no es válida
- **THEN** la prueba muestra el error del proveedor sin revelar la clave

### Requirement: Valores en vigor del servidor

El resumen de Settings SHALL informar de los valores que el backend aplica en ese momento: versión, duración de la sesión, límite de tiempo, espera antes de forzar una parada, ejecuciones simultáneas y si el almacenamiento admite escritura. MUST NOT mostrar un límite que no se aplica.

#### Scenario: Límite de ejecuciones configurado

- **WHEN** el backend arranca con `QUALNEXA_MAX_CONCURRENT_EXECUTIONS=4`
- **THEN** Settings → Execution muestra hasta 4 ejecuciones simultáneas
