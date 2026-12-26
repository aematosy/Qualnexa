# Design

## Context

El backend lanza procesos y lee carpetas por diseño: es una herramienta local. La web la sirve Vite en desarrollo.

## Goals / Non-Goals

**Goals:** publicar sin exponer el servidor; que la versión local no cambie; que un fallo de configuración se vea al arrancar.

**Non-Goals:** separar equipos (todos los invitados ven todo), varias instancias a la vez, contenedores.

## Decisions

### Lista de lo permitido, no de lo prohibido

En modo nube solo responden las rutas de una lista; el resto devuelve 403. Una ruta nueva queda cerrada hasta que alguien la añada. Además, el servicio de ejecución y el lector de código se niegan por su cuenta.

### Un interruptor explícito

`QUALNEXA_HOSTED` y no `NODE_ENV`: alguien puede compilar y usar Qualnexa en su equipo sin perder la ejecución local. El modo nube implica cookies seguras y ningún buzón de desarrollo.

### Render sin Docker

Render instala y arranca Node directamente, con los mismos comandos que se prueban en local. Una imagen Docker no se podría probar en este equipo, así que no se entrega.

### Direcciones externas

Un administrador puede configurar la dirección del proveedor de IA. En la nube debe ser HTTPS y resolver a una dirección pública, comprobado en la propia conexión para que un cambio de DNS no lo evite, y sin seguir redirecciones.

### IP del visitante

Una cabecera solo es fiable si la pone el proxy. `QUALNEXA_CLIENT_IP_HEADER` nombra la del hosting; sin ella se usa la conexión y el límite por IP es común, que es más estricto pero no se puede falsear.

### Copias

Volcado de las tablas, comprimido, en `backups/` del almacén, una vez al día y al despertar si falta; se conservan 7. No incluye sesiones ni enlaces de un solo uso. Se restaura solo en una base vacía. Neon gratuito guarda 6 horas de historial, insuficiente por sí solo.

### Invitación sin correo

Sin dominio propio, Resend solo entrega a la dirección de su titular. La respuesta a invitar incluye el enlace, visible una vez y solo para quien administra. La invitación se conserva aunque el correo falle.

## Risks / Trade-offs

- **Quien administra puede aceptar en nombre del invitado** → ya puede crear y desactivar cuentas; se acepta.
- **Copias en la misma cuenta que los archivos** → se documenta descargar una de vez en cuando.
- **La clave `QUALNEXA_SECRET_KEY` no está en la copia** → sin ella se pierden solo los secretos de Settings; se documenta guardarla.
- **Cabecera de IP de Render sin documentar** → se comprueba al publicar.
- **Plan gratuito dormido** → el script de CI reintenta.

## Migration Plan

Sin cambios para quien no active el modo nube. Volver atrás es desplegar el commit anterior.
