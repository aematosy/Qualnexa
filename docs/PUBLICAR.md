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

## Ejecutar los tests desde la página

Hay dos formas, y puedes usar las dos. **En tu equipo**: tiene que estar encendido, y no hace falta GitHub. **En GitHub**: funciona con tu equipo apagado.

### En GitHub

1. **Settings → GitHub → Create the key in GitHub**. En *Repository access* elige *Only select repositories* y marca los de tus tests. Copia la clave, pégala en la página y pulsa **Save** y **Test the key**.
2. En un proyecto que ya recibe resultados, **Connect GitHub**. En uno nuevo, **Add project → In GitHub Actions**.
3. Pulsa **Run**. El resultado y el reporte llegan solos.

- El workflow necesita `workflow_dispatch` entre sus `on:` y los pasos de **Integrations**, que envían los resultados.
- Si declara `inputs` (por ejemplo, etiquetas), la página los pregunta al pulsar Run.
- La clave caduca a los 90 días, salvo que elijas otro plazo: entonces crea otra y guárdala en el mismo sitio.
- Solo ejecutan los administradores, salvo que lo permitas al conectar el proyecto.

### En tu equipo

Los tests corren con lo que ya tienes instalado. Lo que falte (Java 17 o 21, Maven, Python, Pytest…) lo prepara Qualnexa sin instalarlo en tu equipo.

1. En tu equipo, abre Qualnexa como siempre: `npm run dev` en su carpeta.
2. En la página publicada: **Projects → Add project → Connect this computer**. Se abre una pestaña de tu equipo: pulsa **Allow**. Solo se hace una vez. Después ya no hace falta abrir Qualnexa en tu equipo: el ejecutor arranca al iniciar sesión.
3. En la misma ventana de la página, pulsa **Choose a folder**: se abre el Finder o el Explorador de Windows. Elige la carpeta de un proyecto, o la que los contiene a todos, y después pulsa **Run**.

| Para | Comando, en la carpeta de Qualnexa |
|---|---|
| Compartir otra carpeta o proyecto | `npm run runner -- add "/ruta/de/tus/tests"` |
| Dejar de compartirla | `npm run runner -- remove "/ruta/de/tus/tests"` |
| Ver cómo está | `npm run runner -- status` |
| Pararlo y que no arranque más | `npm run runner -- uninstall` |

- Con el equipo apagado o suspendido, la ejecución espera a que vuelva.
- Al principio solo ejecutan los administradores. En **Computers** puedes permitirlo al resto del equipo.
- El equipo solo ejecuta tests de los proyectos añadidos. De los demás proyectos de la carpeta envía el nombre, el framework y su ruta dentro de ella. No envía su código. La salida de cada ejecución sí se ve en Qualnexa, con las rutas que escriba tu herramienta.
- La primera ejecución de un proyecto puede tardar unos minutos mientras se descarga lo que falta. Las siguientes no.
- Lo descargado está en la carpeta `.qualnexa/tools` de tu usuario. Puedes borrarla para recuperar espacio: se vuelve a crear cuando hace falta.
- La pestaña busca Qualnexa en el puerto 8080. Si usas otro, conecta el equipo con el comando que ofrece la misma ventana.
- Si mueves la carpeta de Qualnexa o actualizas Java, vuelve a conectar el equipo.
- En macOS, si la carpeta está en Escritorio, Documentos o Descargas, el sistema puede impedir que se lea en segundo plano: usa otra.

## Qué esperar del plan gratuito

- Mientras un equipo está conectado, el servidor no se duerme. Sin ninguno, se duerme tras 15 minutos sin visitas y tarda cerca de un minuto en despertar. El script del CI espera y reintenta.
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

## Volver atrás desde 1.35.0

**Pulsar Rollback en Render no basta.** 1.35.0 cambia la base al esquema 11, y 1.34.x se niega a arrancar con él.

| Qué pasa | Qué hacer |
|---|---|
| Falla algo pequeño | **Corregir y publicar 1.35.1.** Es lo preferido: no se pierde nada |
| El servidor nuevo no arranca | Render deja el anterior funcionando, pero ese no volverá a arrancar si se duerme. Corregir, o volver con el guion |
| Hay que volver a 1.34.1 | Suspender el servicio en Render, ejecutar `docs/rollback-1.35.0.sql` en el SQL Editor de Neon, elegir el deploy de 1.34.1 y reanudar |
| Los datos están mal | Restaurar en Neon el punto anterior al despliegue y elegir 1.34.1. Se pierde lo hecho desde entonces |

El guion conserva cuentas, proyectos, ejecuciones y aplicaciones conectadas. Se pierden el historial de permisos y la actividad de las aplicaciones. Ojo: 1.34.1 no tiene permiso aparte para el código.

Antes de publicar, crea en Neon una rama desde la principal, `before-1-35-0`: es el punto recuperable, y no caduca como el historial.
