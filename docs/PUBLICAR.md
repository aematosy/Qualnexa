# Publicar Qualnexa en internet

Para un solo equipo: **todas las personas invitadas ven los mismos proyectos**. Los tests se ejecutan en tu CI y Qualnexa recibe los resultados.

Al terminar tendrás una dirección como `https://qualnexa.onrender.com`.

Las claves se escriben solo en Render. No las pegues en un chat ni las subas al repositorio.

## Antes de empezar

El código, incluido `render.yaml`, tiene que estar en GitHub: Render lo descarga de ahí.

## 1. Base de datos: Neon

1. Crea una cuenta en [neon.com](https://neon.com) y un proyecto en **AWS US East (N. Virginia)**, la misma zona que el servidor. La zona no se puede cambiar después.
2. Pulsa **Connect**, apaga **Connection pooling** y copia la dirección que empieza por `postgresql://`. Será `DATABASE_URL`. Lleva la contraseña dentro: guárdala en un gestor de contraseñas.

## 2. Archivos: Neon

En la misma cuenta y el mismo proyecto. El plan gratuito incluye 5 GB y no pide tarjeta.

1. En el proyecto, abre **Object storage** y pulsa **Create bucket**. Nombre `qualnexa`, visibilidad **Private** (no se puede cambiar después). Será `QUALNEXA_S3_BUCKET`.
2. Pulsa **Connect**, pestaña **Storage**, y guarda en tu gestor de contraseñas:
   - `AWS_ENDPOINT_URL_S3` → `QUALNEXA_S3_ENDPOINT`
   - `AWS_ACCESS_KEY_ID` → `QUALNEXA_S3_ACCESS_KEY_ID`
   - `AWS_SECRET_ACCESS_KEY` → `QUALNEXA_S3_SECRET_ACCESS_KEY`

También sirve Cloudflare R2 (10 GB gratis, pero pide una forma de pago). En ese caso, cambia `QUALNEXA_S3_REGION` a `auto` en Render.

## 3. Correo: Resend

1. Crea una cuenta en [resend.com](https://resend.com) **con el mismo correo que usarás para administrar Qualnexa**.
2. Crea una API key → `RESEND_API_KEY`.
3. En `EMAIL_FROM` escribe `Qualnexa <onboarding@resend.dev>`.

Sin un dominio propio, Resend solo entrega correos a tu propia dirección. Basta para empezar: al invitar, Qualnexa te da un enlace que envías tú por donde quieras. Lo que no podrán hacer los demás es recuperar su contraseña por correo. Con un dominio verificado en Resend, cambias `EMAIL_FROM` y todo llega solo.

## 4. Servidor: Render

1. Crea una cuenta en [render.com](https://render.com) y conéctala con GitHub, solo con el repositorio de Qualnexa.
2. **New → Blueprint**, elige el repositorio y la rama `main`. Cada cambio que llegue a `main` se publica solo. Render lee `render.yaml`.
3. Escribe los valores que pide: los de arriba y `QUALNEXA_ADMIN_EMAILS`, que es tu correo.
4. Al terminar, abre la dirección que muestra Render y crea tu cuenta con ese correo.
5. En Render, **Environment**, copia `QUALNEXA_SECRET_KEY` y guárdala en un gestor de contraseñas. Sin ella no se pueden leer las claves guardadas en Settings.

Si falta algo, Qualnexa no arranca y los logs de Render dicen qué variable es.

## 5. Tu equipo y tu CI

1. **Settings → Team**: invita y, si el correo no llega, copia el enlace.
2. **Projects → Add project**, y en **Integrations** crea un token y copia los pasos para GitHub Actions, GitLab CI o Jenkins.

## Qué esperar del plan gratuito

- El servidor se duerme tras 15 minutos sin visitas y tarda cerca de un minuto en despertar. El script del CI espera y reintenta.
- Neon guarda 1 GB de datos y 5 GB de archivos, con 5 GB de descargas al mes entre los dos. Al agotar las descargas, Qualnexa deja de funcionar hasta el mes siguiente. En **Settings → Storage** puedes limitar cuántos días se conservan reportes y logs.

## Copias de seguridad

Cada día que el servidor está despierto, Qualnexa guarda una copia de la base en el bucket, carpeta `backups/`, y conserva las 7 últimas. **Settings → About** muestra la fecha de la última. Al restaurar se pierde lo ocurrido desde esa copia: como mucho, un día de uso.

La copia contiene correos y contraseñas cifradas: el bucket debe seguir siendo privado. Descarga una de vez en cuando, porque los datos y las copias están en la misma cuenta de Neon: si se pierde, se pierde todo.

Para restaurar:

1. Crea una base nueva y vacía en Neon.
2. En tu equipo, pon en `backend/.env` su `DATABASE_URL`, la misma `QUALNEXA_SECRET_KEY` y las variables `QUALNEXA_S3_*`, incluida `QUALNEXA_S3_REGION=us-east-1`.
3. Ejecuta:

   ```bash
   npm --prefix backend run restore
   ```

4. Quita esas líneas de `backend/.env`, o tu Qualnexa local usará la base publicada.
5. Cambia `DATABASE_URL` en Render. Todas las personas vuelven a iniciar sesión con su contraseña.

Nunca escribe sobre una base que ya tenga datos.
