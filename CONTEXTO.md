# Qualnexa — Contexto de trabajo

> Documento vivo y versionado. Se lee al **empezar cada sesión** y se actualiza al **terminar cada cambio**.
> Reglas permanentes del proyecto: [`CLAUDE.md`](CLAUDE.md). Comportamiento acordado del sistema: [`openspec/specs/`](openspec/specs).

**Última actualización:** 2026-12-27 · **Rama principal:** `main`, que es lo que se publica en Render. Los cambios se hacen en una rama aparte y pasan a `main` cuando están probados y el usuario lo aprueba.

---

## 1. Arranque diario

```bash
git status && git log --oneline -10      # dónde quedamos
npx openspec list                        # changes en curso
npx openspec list --specs                # capacidades especificadas
npm install && npm --prefix backend install && npm --prefix frontend install   # si cambiaron dependencias
find . -name '._*' -not -path './.git/*' -delete   # ver "Entorno local"
npm run dev                              # backend :8080 + frontend :5173
```

Validaciones antes de cerrar un cambio:

```bash
npm --prefix backend run typecheck
npm --prefix backend run lint            # promesas sin await
npm --prefix backend test
npm --prefix frontend test
npm --prefix frontend run build
npx openspec validate --all --strict
```

## 2. Cómo trabajamos (OpenSpec)

Todo cambio de comportamiento pasa por OpenSpec (`openspec/`, schema `spec-driven`, artefactos en español con palabras clave SHALL/MUST en inglés):

1. **Proponer** → `openspec-propose` (skill) o `npx openspec new change <nombre>`: `proposal.md`, delta de specs, `design.md`, `tasks.md`.
2. **Implementar** → `openspec-apply-change`, marcando tareas `- [x]`.
3. **Validar** → `npx openspec validate --all --strict` + typecheck/build + prueba E2E real.
4. **Archivar** → `npx openspec archive <nombre> -y` (mueve el change a `changes/archive/` y actualiza `openspec/specs/`).
5. **Actualizar este archivo** (estado, roadmap, bitácora) y hacer commit.

Cambios solo de tooling o documentación: `skip_specs: true` en el `.openspec.yaml` del change.

## 3. Arquitectura (resumen)

| Capa | Dónde | Notas |
|---|---|---|
| Analytics | `backend/src/core/analytics/`, `api/analytics-routes.ts` | `GET /api/analytics/dashboard?days=7|14|30&tzOffsetMinutes=`: KPIs y periodo anterior, serie diaria, salud por proyecto, tests con más fallos e inestables, categorías, activas y recientes; calculado sobre las ejecuciones almacenadas. |
| Frontend | `frontend/` React 19 + Vite + Tailwind | Casi todo en `App.tsx` + `components/` (Dashboard en `components/dashboard/`, gráficos SVG propios). Proxy `/api` → `127.0.0.1:8080`. Sidebar completo (Dashboard, Projects, Executions, Environments, History, Reports + detalle, Settings), traído de la rama `feature/execution-lifecycle-runs-fix`. |
| API | `backend/src/api/*-routes.ts` (Fastify + zod) | Auth en `server.ts` (en memoria). Rutas de proyectos/ejecuciones sin auth. |
| Dominio | `backend/src/core/{project,inspection,execution}` | `ExecutionPlanner`, `ExecutionService`, `execution-outcome.ts` (clasificación de estados). |
| Adapters | `backend/src/adapters/{runtimes,build-tools,frameworks,execution}` | Discovery: Serenity, Karate, Cucumber, JUnit/TestNG (Selenium, REST Assured, Appium), Playwright, Cypress, WebdriverIO, Jest, Vitest, Mocha, Cucumber.js, Pytest y, para el resto, los comandos del proyecto. Ejecución: Maven, Gradle, Node, Python, comandos del proyecto, Custom Command. |
| Proceso | `backend/src/infrastructure/process/node-process-executor.ts` | `spawn` sin shell, grupo de procesos, timeout y kill de árbol. |
| Resultados | `backend/src/results/` | JUnit XML, detalle de Karate y reportes en ZIP (`report-archive.ts`; se abren con `api/report-routes.ts`). JUnit (surefire/failsafe/Gradle). Artifacts → almacén de archivos. |
| Entorno | `backend/src/environment/` | Doctor, discovery y selección de JDK. |
| Persistencia | `backend/src/infrastructure/persistence/database.ts` (PostgreSQL) | Todo en PostgreSQL: el servidor de `DATABASE_URL` o, sin ella, uno embebido (PGlite) en `<QUALNEXA_DATA_DIR>/postgres`, de un solo proceso. Solo los planes de ejecución siguen en memoria. |
| Archivos | `backend/src/infrastructure/storage/`, `backend/src/core/storage/` | Carpeta de datos o S3/R2 (`QUALNEXA_S3_*`). Con S3, `<datos>/artifacts` es la sala de espera de lo no subido. Logs terminados en `logs/<id>.jsonl.gz`. Repaso cada 10 min (`storage-keeper.ts`). |

Flujo: `POST /api/projects/inspect` → `POST /api/executions/plan` → `POST /api/executions/jobs` (202, background) → polling `GET /api/executions/jobs/:id` + `GET /api/executions/jobs/:id/logs?after=<seq>` (1,2 s) → estado final + resultado + artifacts.

## 4. Soporte de frameworks hoy

| Framework | Discovery | Ejecución | Resultados |
|---|---|---|---|
| Serenity / Cucumber (Maven/Gradle) | Sí | Sí: tag, feature y scenario (`cucumber.features`); entorno con `-Denvironment` | JUnit XML (también en `<build><directory>` propio) |
| Karate (Maven/Gradle) | Sí | Sí: tag, feature y scenario (`karate.options`) | JUnit XML (también en `<build><directory>` propio) |
| Playwright | Sí: tests con título literal (sin describes), id `ruta:línea`, tags `@x` de título, `{ tag }` y describes | Sí: spec, test (`ruta:línea`), tag (`--grep`); entorno = project del config o `QUALNEXA_ENVIRONMENT` | JUnit (`--reporter=list,junit,html`) |
| Pytest | Sí: node ids, clases, markers `@x` | Sí: archivo, node id, `-m`; `.venv` del proyecto; `QUALNEXA_ENVIRONMENT` | JUnit (`--junitxml`) |
| Cypress | No | Solo vía Custom Command | No |
| JUnit / TestNG / Selenium | Sin adapter propio | Si son Maven/Gradle | JUnit XML |
| Custom Command | — | Sí | Solo si deja JUnit XML |

## 5. Roadmap E2E (prioridad actual)

Objetivo: Project → Execute → RUNNING → logs → resultado → persistencia.

| # | Paso | Estado |
|---|---|---|
| 1 | Estados `ERROR`/`TIMEOUT`, `trigger`, ERROR vs FAILED | ✅ Hecho (commit `9aa0de4`) |
| — | Selección automática de JDK por proyecto | ✅ Hecho (change archivado `2026-12-05-add-java-runtime-auto-selection`) |
| 2 | Persistencia real de ejecuciones y proyectos (detrás de los stores actuales) | ✅ Hecho (change archivado `2026-12-05-persist-projects-and-executions`) |
| 3 | Logs como entradas con timestamp/stream/fuente + `GET …/logs?after=` | ✅ Hecho (change archivado `2026-12-05-structured-execution-logs`) |
| 4 | `GET /api/executions?projectId=` (listado e histórico) | ✅ Hecho (change archivado `2026-12-06-add-execution-history`) |
| 5 | Validar E2E con proyecto Maven real y Custom Command | ✅ Hecho con `Karate_v2_demo` y `serenity-screenplay` (tag, feature, scenario; change archivado `2026-12-06-fix-maven-cucumber-execution`) |
| 6 | Adapters de ejecución npm (Playwright) y pytest + parsers | ✅ Hecho (0.7.0, change archivado `2026-12-06-add-pytest-playwright-execution`) |

## 5b. Evolución de producto (plataforma de observabilidad de calidad)

Visión: además de ejecutar, Qualnexa interpreta resultados con agentes de IA y centraliza la señal de calidad de todos los pipelines.

| Fase | Contenido | Estado |
|---|---|---|
| 1 | **AI Insights**: proveedor configurable (Claude / OpenAI / Ollama), triage de fallos, tests inestables, briefing y asistente con herramientas | ✅ Hecho (1.3.0, change `2026-12-06-add-ai-insights`) |
| 2 | **Ingesta CI/CD**: API con token para publicar JUnit/Allure desde GitHub Actions / GitLab / Jenkins / Azure con rama, commit y entorno | ✅ Hecho (1.4.0, change `2026-12-06-add-ci-ingestion`) |
| 3 | **Comparación de entornos y ramas** (sección Compare) e **histórico por test** | ✅ Hecho (1.6.0, change `2026-12-07-add-environment-comparison`) |
| 4 | **Notificaciones** Slack / Microsoft Teams / Email (ejecución fallida, regresión, test inestable nuevo, caída de pass rate, recuperado; análisis de IA opcional) | ✅ Hecho (1.7.0, change `2026-12-07-add-notifications`) |
| 5 | **Cuentas de equipo** (Google/GitHub/email, roles, invitaciones) y **Settings funcional** (1.5.0, change `2026-12-06-add-team-accounts`); **landing pública** (1.9.0, change `2026-12-08-add-public-landing`) | ✅ Hecho |

### Configuración de la IA (Settings → AI provider, o variables del backend)

Un `ADMIN` la cambia desde Settings sin reiniciar; las claves se guardan cifradas. **Proveedores:** Anthropic Claude, OpenAI (ChatGPT), Google Gemini, GitHub Models, Azure OpenAI, OpenRouter, Groq, Mistral, DeepSeek, xAI Grok, Ollama, LM Studio y cualquier servidor compatible con OpenAI (vLLM, LiteLLM…). "Load models" lista los modelos del proveedor. GitHub Copilot no tiene API pública: se usa GitHub Models con un token de GitHub (permiso "Models: read"). Las variables de entorno siguen funcionando y, si están definidas, mandan sobre Settings (se muestran bloqueadas).

| Variable | Valor |
|---|---|
| `QUALNEXA_AI_PROVIDER` | id del catálogo (`core/ai/provider-catalog.ts`): `anthropic` (por defecto), `openai`, `gemini`, `github`, `azure-openai`, `openrouter`, `groq`, `mistral`, `deepseek`, `xai`, `ollama`, `lmstudio`, `openai-compatible` |
| `QUALNEXA_AI_MODEL` | Claude: por defecto `claude-opus-5-5`. OpenAI/Ollama: obligatorio (p. ej. `qwen3:14b`, instalado localmente) |
| `QUALNEXA_AI_EFFORT` | Claude: `low`…`max` (por defecto `high`) |
| `QUALNEXA_AI_BASE_URL` | Opcional (Ollama: `http://127.0.0.1:11434/v1`) |
| Credenciales | Claude: `ant auth login` o `ANTHROPIC_API_KEY`; OpenAI `OPENAI_API_KEY`; Gemini `GEMINI_API_KEY`; GitHub `GITHUB_MODELS_TOKEN`; Azure `AZURE_OPENAI_ENDPOINT` + `AZURE_OPENAI_API_KEY` (+ `AZURE_OPENAI_API_VERSION`); OpenRouter/Groq/Mistral/DeepSeek/xAI `<PROVEEDOR>_API_KEY`; custom `QUALNEXA_AI_BASE_URL` + `QUALNEXA_AI_API_KEY` opcional |

Ejemplo local sin coste: en Settings → AI provider elegir Ollama y el modelo `qwen3:14b` (o `QUALNEXA_AI_PROVIDER=ollama QUALNEXA_AI_MODEL=qwen3:14b` en el entorno).

### Ingesta desde CI/CD

1. Sección **Integrations** → elegir proyecto (o crear uno "CI only") → **Create token**. El token (`qnx_…`) se muestra una sola vez; guardarlo como secreto del pipeline (`QUALNEXA_TOKEN`). En la base solo queda su hash.
2. En el pipeline: descargar `GET /api/ingest/qualnexa-publish.sh` y ejecutarlo con `QUALNEXA_URL`, `QUALNEXA_TOKEN` y los globs de resultados (por defecto `**/*.xml` y `allure-results/*-result.json`). Detecta GitHub/GitLab/Jenkins/Azure (rama, commit, build, URL). Opcionales: `QUALNEXA_ENVIRONMENT`, `QUALNEXA_ANALYZE=true` (triage IA automático si falla), `QUALNEXA_STRICT=true` (falla el pipeline si la ejecución no pasa). Ejemplos en `ci/examples/`.
3. API: `POST /api/ingest/v1/executions` (Bearer, multipart: `metadata` JSON + archivos `.xml`, `*-result.json`, `.zip` como artifact; máx. 50 MB / 200 archivos). Reintentos con el mismo `externalId` devuelven la ejecución existente (200, `duplicate: true`).

Formatos aceptados: JUnit XML, Allure `*-result.json`, Cucumber JSON (Cucumber-JVM, Serenity, cucumber-js) y el reporter JSON de Playwright; los JSON se reconocen por su contenido. Solo un `ADMIN` crea o revoca tokens.

### Notificaciones (Settings → Notifications, solo ADMIN)

- **Canales:** Slack (incoming webhook de `hooks.slack.com`), Microsoft Teams (webhook de Workflows `*.logic.azure.com` / `*.environment.api.powerplatform.com` o conector `*.webhook.office.com`) y email (usa Settings → Email). Las URLs se guardan cifradas y solo se ven host y 4 últimos caracteres. Botón "Test" en cada canal.
- **Reglas:** eventos (ejecución fallida, regresión, nuevo test inestable, caída de pass rate con umbral, recuperado), filtros por proyecto, entorno, rama (`release/*`) y origen (Qualnexa/CI), canales y "Include the AI analysis" (segundo mensaje cuando termina el triage).
- **Comportamiento:** se evalúa al terminar cada ejecución local o publicada desde CI, en segundo plano; mismo aviso no se repite en 6 h; reintentos ante 5xx/429/red (2, 10, 30 s); histórico de los últimos 2.000 envíos.
- **Hosts:** solo HTTPS de los proveedores; `QUALNEXA_NOTIFICATIONS_ALLOW_ANY_HOST=true` permite otros hosts HTTPS (Mattermost, gateways internos).
- **E2E:** la sección `notifications` necesita un certificado autofirmado (`QUALNEXA_E2E_TLS_CERT`/`KEY`) y el backend con `NODE_EXTRA_CA_CERTS=<cert>` y `QUALNEXA_NOTIFICATIONS_ALLOW_ANY_HOST=true`.

### Cuentas, acceso y Settings

- **Toda la API exige sesión**, salvo el login/registro (`/api/auth/*`), la ingesta con token y la descarga del script. CORS y las peticiones que cambian datos solo se aceptan desde el origen del frontend (`FRONTEND_URL`, con sus variantes `localhost`/`127.0.0.1`).
- **Primer arranque:** la primera cuenta que se registra es `ADMIN`. Antes de exponer una instancia nueva definir `QUALNEXA_ADMIN_EMAILS` para que nadie más pueda reclamarla.
- **Formas de entrar:** email + contraseña (activación por correo), Google y GitHub (solo emails verificados; la URL de callback se copia desde Settings → Sign-in & access y es `<FRONTEND_URL>/api/auth/oauth/<proveedor>/callback`, pasando por el proxy). Abrir Qualnexa en la misma dirección que `FRONTEND_URL` al usar Google/GitHub.
- **Quién puede crear cuenta:** invitados, dominios de `QUALNEXA_ALLOWED_DOMAINS`, o cualquiera con `QUALNEXA_OPEN_SIGNUP=true`. Los `ADMIN` invitan desde Settings → Team.
- **Correo:** Resend (`RESEND_API_KEY` + `EMAIL_FROM`, o desde Settings → Email). Sin clave y fuera de producción, los correos quedan en `GET /api/auth/dev-mailbox`; en producción sin clave, registrarse o invitar falla con un mensaje claro.
- **Secretos de Settings:** cifrados con AES-256-GCM; clave maestra `QUALNEXA_SECRET_KEY` o `<QUALNEXA_DATA_DIR>/secret.key` (600). Hacer copia de esa clave aparte de la base: sin ella hay que volver a introducir los secretos.
- **Buzón de desarrollo:** sin Resend, los correos (activación, invitación, restablecer) se ven en `http://127.0.0.1:5173/#/auth/mailbox`, con botón para abrir cada enlace; solo el más reciente de cada tipo es válido.
- **E2E:** `e2e/full_e2e.py` crea el primer `ADMIN` en un backend nuevo (contraseña aleatoria, activación por el buzón local); contra un backend existente usar `QUALNEXA_E2E_ADMIN_EMAIL` / `QUALNEXA_E2E_ADMIN_PASSWORD`.


## 5c. Qualnexa en la nube

Objetivo: usarla desde cualquier navegador sin instalar nada; los tests corren en el CI de cada equipo. Plan completo en `docs/PLAN_NUBE.md`: PostgreSQL → archivos en la nube → espacios de equipo → publicación → Run en CI. Fase 1 (PostgreSQL) hecha en 1.14.0, change archivado `2026-12-25-postgres-persistence`; falta crear la cuenta de Neon y poner `DATABASE_URL`. Fase 2 (archivos) hecha en 1.15.0, change archivado `2026-12-25-artifact-storage`; falta el bucket (ahora en Neon) y poner `QUALNEXA_S3_*`. Fase 4 (publicación, para un solo equipo) preparada en 1.16.0, change archivado `2026-12-25-hosted-mode` y **publicada el 2026-12-26 en https://qualnexa.onrender.com** (Render, Neon para base y archivos, Resend sin dominio propio). Las fases 3 (espacios de equipo) y 5 (Run en CI) no se empiezan sin que las pida.

**Requisito permanente:** Qualnexa debe funcionar en macOS, Linux y Windows, y nadie debe instalar una base de datos para usarla.

- **Modo nube** (`QUALNEXA_HOSTED=true`): `config/hosted.ts` valida el arranque, `api/hosted-guard.ts` tiene la lista de rutas que responden (**una ruta nueva está cerrada hasta añadirla ahí**), `api/web-routes.ts` sirve `frontend/dist` y las cabeceras, `core/storage/backup.ts` hace la copia diaria. La interfaz lo sabe por `<meta name="qualnexa-mode">` (`lib/platform.ts`).
- **Al publicar, comprobar:** que `cf-connecting-ip` llega de Render y que un valor falso enviado por el visitante no aparece en `remoteAddress` de los logs. Render no documenta esa cabecera.
- Probar los tests contra un PostgreSQL real: `TEST_DATABASE_URL=postgresql://… npm --prefix backend test` (crea esquemas `test_*`; usar una base desechable).
- Copia de seguridad local: parar el backend y copiar `backend/.data` entero. Con servicios externos, copiar la base **y** el bucket: los logs terminados ya no están en la base.

- **Equipos conectados** (`connected-computers`): Run en la versión publicada ejecuta en el equipo del usuario. Servidor: `core/runners/`, `api/runner-routes.ts`. Programa del equipo: `backend/src/runner/` (`npm run runner -- help`), con datos en `~/.qualnexa-runner`. Usa el mismo motor (`composition.ts`).

## 6. Limitaciones conocidas

- Equipos conectados: sin Custom Command, elección de JDK ni ver el código desde la versión publicada; una ejecución a la vez por equipo. El arranque automático se ha instalado, ejecutado y quitado en Linux y Windows (GitHub Actions); no se ha probado reiniciar la sesión. Necesita la carpeta de Qualnexa instalada en el equipo. Un equipo sin actualizar puede dejar de entenderse con una versión publicada más nueva: actualizar los dos.

- Modo nube: en Render responden la web, la API, el control de sesión y Neon; falta comprobar allí el guardado de archivos, el correo, la copia diaria y `cf-connecting-ip`. Antes de publicar se probó con los comandos de `render.yaml` en macOS, PostgreSQL y S3 locales y un Resend simulado. Para un solo equipo y una sola instancia (límites de intentos en memoria). La copia es diaria y solo mientras el servidor está despierto. La copia y los archivos comparten cuenta. Sin dominio en Resend, los invitados no pueden recuperar la contraseña por correo.

- PostgreSQL: Neon no se ha probado todavía (sí un PostgreSQL local, con y sin 120 ms de latencia añadida). Cada petición con sesión hace dos consultas antes de la suya, así que el backend publicado debe estar en la misma región que la base.
- Archivos: R2 real sin probar (sí un servidor S3 local, con las firmas comprobadas por la librería oficial de AWS). Volver de S3 a la carpeta no trae los archivos de vuelta. Los XML originales de `<datos>/reports` no se suben (su resultado sí está en la base); con R2 se quedan en el servidor hasta que vencen o se pierde el disco. Máximo 5 GB por archivo. Un corte del almacén al descargar se ve como un mensaje JSON.
- Windows: los comandos `.cmd`/`.bat` se lanzan con `cross-spawn`; las ejecuciones se prueban en Windows Server con GitHub Actions. `ci/qualnexa-publish.sh` necesita bash (Git Bash).
- Cola de ejecuciones en memoria (2 a la vez, `QUALNEXA_MAX_CONCURRENT_EXECUTIONS`; una por carpeta): al reiniciar, lo que esperaba termina en `ERROR`. El límite solo se cambia por variable de entorno, con reinicio. No protege de tests lanzados fuera de Qualnexa sobre la misma carpeta.
- Los planes de ejecución siguen en memoria (se pierden al reiniciar). Usuarios y sesiones ya son persistentes; el límite de intentos de login es en memoria (una instancia).
- Proyectos subidos como zip viven en el `tmpdir` del sistema; tras reiniciar el equipo sus ejecuciones terminan en `ERROR`.
- Si el backend muere, los procesos de tests lanzados pueden seguir vivos (no se guarda el `pid`).
- `parameters` del plan se aceptan pero no llegan al comando.
- El diálogo de configuración no permite editar las variables de entorno del Custom Command (se conservan las guardadas por API).
- El diálogo de logs muestra como máximo las últimas 5.000 líneas; el log completo está en `GET /api/executions/jobs/:id/logs`.
- Enlace de resultados con el catálogo (`catalogTestId`): solo cuando la correspondencia es única entre los tests planificados; dos tests de Playwright con el mismo título en un spec, o scenarios repetidos sin feature identificable en Cucumber, quedan sin enlazar. Las ejecuciones anteriores a 0.9.0 no tienen enlace.
- Las ejecuciones guardadas antes de 1.12.0 con todos los tests omitidos siguen en `PASSED` (no se reescribe el histórico).
- Ingesta CI: un XML dañado se avisa y evita el verde; un JSON que no se puede leer se nombra en el log como ignorado, y un `*-result.json` de Allure dañado se ignora sin avisar.
- El provider genérico de Maven usa `karate.env` como propiedad de environment por defecto (lógica de framework en el núcleo).
- Un Custom Command cuyos tests fallan sin generar JUnit XML termina en `ERROR` (decisión deliberada: no inventar `FAILED` sin pruebas).
- Catálogo de Playwright: no ve tests generados en bucles ni declarados con un `test` renombrado (`test.extend`); los proyectos Playwright registrados antes de 0.8.0 deben re-analizarse (botón Re-scan) para tener ids `ruta:línea` y etiquetas con `@` (mientras tanto, la selección de tests cae a `--grep` por título).
- IA: un solo modelo para todos los agentes; proveedores sin API compatible con OpenAI (Vertex con cuenta de servicio, Bedrock) solo mediante un gateway (LiteLLM) como "OpenAI-compatible"; las capacidades (JSON Schema/JSON, herramientas) son por proveedor y algunos modelos de OpenRouter/GitHub pueden diferir (hay reintento con modo JSON y mensaje claro si no admiten herramientas). Solo Ollama se probó de verdad; el resto con respuestas simuladas.
- Notificaciones: sin cola persistente (si el backend cae justo al terminar una ejecución, ese aviso se pierde); el seguimiento de IA vive en memoria (máx. 20 min) y se pierde al reiniciar; las ejecuciones marcadas `ERROR` al arrancar no notifican; sin hilos de Slack ni bots interactivos.
- Compare y el histórico por test se calculan al leer (60 días en Compare, hasta 90 en el histórico), sin tabla de resultados por test. Los nombres de entorno no se normalizan (`staging` ≠ `stg`), y un test sin enlace al catálogo se identifica por suite + nombre, así que el JUnit y el JSON de Playwright del mismo test sin catálogo cuentan como dos tests.
- Dashboard: lee las ejecuciones del periodo y el anterior (máx. 60 días) en cada consulta, sin agregados persistidos; los tests sin `catalogTestId` (anteriores a 0.9.0) se agrupan por suite + nombre. "Inestable" = pasó y falló en el periodo (no reintentos del mismo run salvo `FLAKY`).
- Edición de datos: Excel solo en la primera hoja; tablas de Examples con comentarios entre filas no se editan desde Qualnexa; Examples dinámicos que no sean `read('…csv|xlsx')` solo se muestran.
- AI Insights: con Ollama local (`qwen3:14b`) cada análisis tarda 2–4 min y los modelos pequeños pueden dar textos menos precisos; con Claude es más rápido y fiable pero tiene coste. Los análisis se guardan y no se repiten solos. Por eso la nota de salud del briefing se calcula en código, no la da el modelo.
- Ingesta CI: Qualnexa no relanza pipelines ("Re-run in CI" abre el pipeline de origen). Cucumber JSON cuenta los steps `undefined`/`pending` como fallo (modo estricto por defecto de Cucumber).
- Cuentas: sin 2FA, SSO empresarial (SAML/OIDC genérico) ni permisos por proyecto; dos roles (`ADMIN`, `MEMBER`). Un registro con contraseña sin activar puede reiniciarse con otra contraseña hasta que alguien abra el enlace de activación.
- En discos exFAT, un `.venv` con archivos `._*.pth` hace fallar a Python con `UnicodeDecodeError`: borrar `._*` tras instalar dependencias.
- Catálogo de proyectos: no se re-analiza solo; tras añadir, renombrar o borrar tests hay que pulsar Re-scan (las ejecuciones siempre usan el código actual de la carpeta). Los proyectos subidos (zip/carpeta) son una copia y hay que volver a subirlos. En Playwright, mover un test de línea cuenta como un test eliminado y otro añadido en el resumen.
- Proyecto Java sin versión declarada: usa la JDK por defecto; sin ninguna, descarga Java 21.
- Herramientas automáticas: probadas en macOS (arm64), Linux y Windows (x64). En Windows, Gradle no puede ejecutar tests si la ruta del proyecto o la de las herramientas tiene acentos (límite de Gradle). No instalan bibliotecas del sistema (en Linux, los navegadores de Playwright pueden pedirlas). Las dependencias de Playwright van en el `node_modules` del proyecto y sus navegadores, en la carpeta común de Playwright; si ya hay `node_modules`, no se comprueba que esté al día. Karate UI y Selenium usan el Chrome del equipo. Las versiones de Maven, Gradle y uv se fijan en `environment/toolchain/tools.ts`.
- `frontend/.axet-code/` (232 archivos de caché) está commiteado por error.
- Carga: `cd backend && PGBIN=<carpeta de initdb> npx tsx ../perf/run.mts 300,1000 45 k6,gatling,locust` (antes, `npm run build`). Solo contra su copia desechable.
- Tests unitarios del backend: `npm --prefix backend test` (`node:test`). E2E completo: `e2e/full_e2e.py` contra un backend en un puerto de prueba y un `QUALNEXA_DATA_DIR` temporal (ver `e2e/README.md`).

## 7. Entorno local (máquina de desarrollo)

- **Proyectos reales de prueba** (en `/Volumes/MASSACRE/PROYECTOS_AUTOMATION/`):
  - `Karate_v2_demo`: Karate 2.1 (Maven, Java 21), API contra restful-booker y UI contra OrangeHRM. Tags útiles: `@smoke`, `@api`, `@booking`.
  - `serenity-screenplay`: Serenity 4 + Cucumber (Maven failsafe, Java 11 → usa 17), UI contra OpenCart. Usar entorno `ci` (headless) y la feature de login; `registrarUsuario.feature` crea usuarios en el sitio de demo.
  - Ambos compilan en `~/.cache/maven-builds/<artifactId>` (`<build><directory>`). Un proyecto registrado antes de 0.5.0 hay que reinspeccionarlo (conserva el `id`) para que se detecte.

- **Disco externo exFAT** (`/Volumes/MASSACRE`): macOS crea archivos `._*`. Rompen git (`.git/objects/pack/._*.idx`) y binarios nativos (`bcrypt` carga `._bcrypt_lib.node`). Borrarlos tras cada `npm install`: `find . -name '._*' -not -path './.git/*' -delete` (en `.git` también si git da errores). `._*` está en `.git/info/exclude`.
- **Java:** Temurin 17 (por defecto), Homebrew `openjdk@21` y `openjdk` 27. En la terminal, `usejava 21` / `usejava 17` y cambio automático al hacer `cd` según `.java-version`/`pom.xml`/Gradle (definido en `~/.zshrc`; copia previa en `~/.zshrc.bak-usejava-20261205`).
- **Herramientas:** Node 25, Maven y Gradle de Homebrew.
- **OpenSpec:** dependencia de desarrollo en la raíz (`npx openspec`), telemetría desactivada.
- **Login con Google (máquina de desarrollo):** cliente OAuth "Qualnexa Dev" del proyecto Google Cloud `qualnexa` (cuenta del usuario), con callback `http://127.0.0.1:5173/api/auth/oauth/google/callback` (y `localhost:5173`). Client ID y secret guardados cifrados en Settings → Sign-in & access de la base local (`backend/.data`), no en `.env`. El consent screen está en modo prueba: solo entran los test users configurados en Google. Vite escucha en `127.0.0.1:5173` (`localhost` solo, en macOS, puede quedar en IPv6 y romper los enlaces de los correos).
- **Identidad git:** no hay configuración global; los commits se hacen con `git -c user.name=… -c user.email=…` usando el mismo autor que los commits recientes (`git log -1 --format='%an <%ae>'`).

## 8. Decisiones tomadas

| Fecha | Decisión |
|---|---|
| 2026-12-05 | `FAILED` solo con resultados parseados que muestran fallos; el resto de terminaciones anómalas son `ERROR`. |
| 2026-12-05 | La JDK se decide al crear el plan (check `java-runtime`) y la ejecución usa exactamente esa. Orden: fijada → exacta → superior más cercana → por defecto. Nunca se toca el Java del sistema. |
| 2026-12-05 | Se usa OpenSpec para todo cambio de comportamiento; este archivo resume estado y bitácora. |
| 2026-12-05 | Persistencia con SQLite integrado en Node (`node:sqlite`): sin dependencias nativas (problema de `._*` en exFAT), API síncrona que mantiene las firmas de los stores. Esquema híbrido: columnas para consultar, JSON para el resto. Journal `DELETE`, no WAL. |
| 2026-12-05 | Re-registrar la misma ubicación conserva el `id` del proyecto. Logs a disco cada ≤2 s; al arrancar, ejecuciones `QUEUED`/`RUNNING` → `ERROR`. |
| 2026-12-06 | `status` canónico (PASSED/FAILED/ERROR/CANCELLED/TIMEOUT; desde 1.10.1 también NO_RESULTS); `lifecycleStatus`/`testResultStatus` de la rama fusionada se derivan de él, nunca se fijan aparte. |
| 2026-12-06 | El histórico mejora las pantallas existentes del usuario (History, panel de ejecuciones del proyecto) en vez de crear otras. History usa `GET /api/executions` (paginado); los listados traen solo totales y `GET /api/executions/jobs` devuelve los mismos resúmenes (desde 1.12.0); el Dashboard usa `GET /api/analytics/dashboard` (desde 1.0.0). |
| 2026-12-06 | Selección Cucumber/Serenity con `cucumber.features`; si un framework no puede aplicar la selección, el plan queda `BLOCKED` (o `WARNING` con Custom Command) en vez de ejecutar todo. Entorno de Serenity con `-Denvironment`. |
| 2026-12-06 | Resultados: se busca también en el `<build><directory>` de Maven (interpolado al inspeccionar) y solo cuentan los reportes creados o reescritos por la ejecución (foto previa de fecha, cambio y tamaño), no por ventana de tiempo. |
| 2026-12-05 | Logs como entradas (`seq`, `timestamp`, `stream` stdout/stderr/system, una línea) en la tabla `execution_logs`; lectura incremental por `after`; el job ya no lleva `stdout`/`stderr`. Límites: 200.000 líneas de salida y 16 KB por línea. Los mensajes `system` nunca incluyen valores de variables de entorno. Se mantiene polling (sin SSE). |
| 2026-12-06 | Playwright y Pytest: Qualnexa pide JUnit XML en `<dataDir>/reports/<jobId>` (Playwright `--reporter=list,junit,html` + `PLAYWRIGHT_JUNIT_OUTPUT_FILE`; Pytest `python -m pytest --junitxml`, intérprete de `.venv`/`venv` o `python3`) sin tocar la config del proyecto. El entorno llega como `QUALNEXA_ENVIRONMENT` y, en Playwright, como `--project` solo si coincide con un project de la config. |
| 2026-12-06 | Catálogo de Playwright con parser ligero propio (sin ejecutar `playwright --list` ni el compilador de TS): tests con título literal, id `ruta:línea`, etiquetas con `@` (título, `{ tag }`, describes); un test concreto se ejecuta por `ruta:línea` en vez de `--grep` por título. |
| 2026-12-06 | Resultados por test enlazados con el catálogo (`catalogTestId`) mediante un `TestResultLinker` por framework (`results/catalog-links/`), buscando solo entre los tests del plan; sin correspondencia única no hay enlace (nunca se adivina). Entidades XML decodificadas con `htmlEntities`. |
| 2026-12-06 | Dashboard de calidad calculado en el backend (`core/analytics`) a partir de las ejecuciones almacenadas, por día local del cliente (`tzOffsetMinutes`); tasas sobre ejecuciones terminadas no canceladas y `null` sin datos; gráficos SVG propios sin librerías nuevas, colores de estado reservados (`--status-*`) siempre con etiqueta/leyenda. |
| 2026-12-06 | Filas de Examples: una ejecución planificada por fila con la línea de la fila y el id del scenario; los frameworks seleccionan por línea (Karate `feature:16:17`, Cucumber `path:line`). Reportes de framework en el directorio de la ejecución cuando el framework lo permite (Serenity `serenity.outputDirectory`). |
| 2026-12-06 | IA con proveedor configurable y bucle de agente propio (no Tool Runner ni Managed Agents), para usar Claude, OpenAI u Ollama por igual con herramientas que leen la base local; Claude por SDK oficial con salidas estructuradas y fallback del servidor. Análisis asíncronos y persistidos; nada se simula si no hay proveedor. |
| 2026-12-06 | Ingesta CI: tokens por proyecto (`qnx_<prefijo>_<secreto>`, solo hash sha256), la publicación crea una Execution normal con `trigger: CI` y los mismos parsers/linkers que las ejecuciones locales; idempotencia por `externalId`; proyectos solo-CI (`ci://<slug>`) que no se ejecutan localmente. |
| 2026-12-06 | Cuentas: sesiones opacas en SQLite (cookie `qnx_session` httpOnly, solo hash sha256 guardado, caducidad deslizante) en vez de JWT, para poder revocarlas; OAuth iniciado en el backend con `state` en cookie; un hook global con lista blanca protege toda la API (una ruta nueva queda protegida por defecto); CSRF por `SameSite=Lax` + comprobación de `Origin`. |
| 2026-12-06 | Configuración editable desde Settings guardada en la tabla `settings` (secretos AES-256-GCM, clave maestra fuera de la base) y leída en cada uso mediante `effectiveEnv()`: el entorno manda sobre lo guardado y nada requiere reiniciar. URLs con tokens de un solo uso se redactan en los logs. |
| 2026-12-07 | Compare e histórico por test calculados al leer sobre las ejecuciones guardadas, con una identidad de test única (`c:<catalogTestId>` o `n:<suite>␟<nombre>`) compartida por Reports, Dashboard, Compare y la IA; tabla `test_results` descartada mientras los volúmenes sean pequeños. Veredictos con orden fijo (Regresión, Mejora, Falla en ambos, Inestable, Más lento ≥1,5× y ≥500 ms, Solo en A/B). |
| 2026-12-07 | Notificaciones por un evento en proceso (`execution-events`) que emiten `ExecutionService` e `IngestionService` tras guardar el estado final; los listeners corren en microtareas y sus fallos nunca afectan a la ejecución. Detección por ámbito entorno + rama; deduplicación por hash (regla, canal, evento, proyecto, ámbito, tests) durante 6 h; webhooks restringidos a hosts HTTPS de los proveedores (evita SSRF). |
| 2026-12-07 | JUnit: los totales salen de los `<testcase>` cuando existen; los atributos de `<testsuite>` solo cuentan si no hay casos (había reportes sin `failures` que se guardaban `PASSED` con tests fallidos). |
| 2026-12-07 | Proveedores de IA como catálogo declarativo (URL, clave, formato estructurado, herramientas, cómo listar modelos) sobre dos implementaciones: SDK de Anthropic y protocolo OpenAI Chat Completions (Azure solo cambia URL y cabecera `api-key`). Copilot excluido por no tener API pública; se ofrece GitHub Models. |
| 2026-12-08 | Landing pública en `#/` sin sesión, solo con contenido estático y la política de registro pública (`/api/auth/providers`); nada del workspace. La sesión caducada va al formulario, no a la landing. Enrutado por hash con una función pura (`lib/public-route.ts`), sin react-router. Sin capturas ni cifras: ilustración esquemática. La lista de funcionalidades es estática: revisarla al añadir capacidades. |
| 2026-12-08 | Re-scan de proyectos con endpoint propio por `id` (`POST /api/projects/:id/rescan`) que reutiliza la inspección y `saveProject`, en vez de que la interfaz vuelva a llamar a `/api/projects/inspect`; el resumen de altas y bajas se calcula en el backend comparando ids del catálogo. Sin re-análisis automático (ni al ejecutar ni con watcher). Un fallo de inspección no guarda nada; un resultado `UNSUPPORTED` sí. |
| 2026-12-25 | Interfaz: rutas por hash con funciones puras (`lib/app-route.ts`) y `React.lazy` por pantalla, sin router ni librería de componentes o animación. El color de estado solo se usa para resultados; las cifras no se animan porque un número intermedio sería falso. |
| 2026-12-25 | Cola en memoria con límite global y una ejecución por carpeta (comparando carpetas, también anidadas): dos procesos en la misma carpeta se pisan los reportes y ninguna foto previa lo arregla. Repetir un plan devuelve su ejecución (`200`) en vez de un error. |
| 2026-12-25 | Ningún verde sin verificación: todos los tests omitidos → `NO_RESULTS`; con algún XML dañado → `ERROR`, o `FAILED` si los demás muestran fallos. |
| 2026-12-25 | **PostgreSQL en todas partes, sin SQLite** (pedido del usuario; sustituye la decisión del 2026-12-05): `pg` con `DATABASE_URL`, PGlite embebido sin ella. Un solo dialecto. La transacción viaja por `AsyncLocalStorage`; lo que debe ocurrir una vez usa bloqueos consultivos o índices únicos. Un corte de la base es 503, nunca sesión caducada ni lista vacía. |
| 2026-12-25 | Almacén de archivos con dos implementaciones (carpeta y S3) y `aws4fetch` para firmar, sin el SDK de AWS. Credenciales solo en el entorno. Lo que queda en la carpeta local es lo pendiente de subir, sin otra lista. Un fallo del almacén nunca cambia un resultado: 503 al leer y reintento al guardar. Conservación desactivada por defecto; al vencer se borran archivos o log, nunca la ejecución. |
| 2026-12-25 | Modo nube con interruptor propio (`QUALNEXA_HOSTED`, no `NODE_ENV`) y lista de rutas permitidas, no prohibidas. Render sin Docker: se prueba lo mismo que se despliega. Direcciones configurables solo públicas, comprobadas al conectar. IP del visitante solo de la cabecera que se configure. Las guardas deciden por la ruta que va a responder (`request.routeOptions.url`), nunca por el texto de la dirección. |
| 2026-12-26 | Run en la versión publicada con un ejecutor propio en el equipo del usuario, no con GitHub Actions (lo pidió el usuario). El equipo siempre llama; el servidor nunca envía comandos ni rutas. Lo que un equipo pide en vacío no puede leer la base, para no agotar las horas gratuitas de Neon. |
| 2026-12-26 | La versión publicada ejecuta de dos formas, pedido del usuario: en GitHub (con su equipo apagado) y en su equipo. Lo de GitHub se une por el id de su ejecución con la ingesta existente, y los valores que se preguntan son los `inputs` del workflow. |
| 2026-12-26 | Qualnexa prepara las herramientas que faltan, pedido del usuario: usa lo instalado si sirve y descarga el resto de su sitio oficial, con la suma comprobada, a `~/.qualnexa/tools`; nunca instala en el equipo. Un `EnvironmentPreparer` por ecosistema, al ejecutar y no en el plan. Sustituye el orden de la JDK del 2026-12-05: la versión exacta se descarga antes de usar una superior. |

## 9. Bitácora (versionada)

### 1.36.0 — 2026-12-27 (rama `feat/mcp-insights`, publicada en Render el 2026-12-27; sin cambios en el Agent ni en la base)

- **MCP, parte 2 (solo lectura):** `compare_runs`, `find_flaky_tests` y `find_slow_tests`. Calcula Qualnexa (`core/analytics/run-insights.ts`), también para el chat de AI Insights. Sin permisos ni migraciones nuevas; con proyección segura, límite de las que leen mucho y actividad.
- **Inestable** es más estricto que en el Dashboard: un solo cambio es un test roto o arreglado. Pendiente decidir si el Dashboard usa la misma regla.
- Sin empezar: lanzar, repetir o cancelar ejecuciones por MCP.

### 1.35.0 — 2026-12-27 (rama `feat/mcp-hardening`, publicada en Render el 2026-12-27; sin cambios en el Agent)

- **MCP endurecido, sin funciones nuevas** (`docs/mcp.md` tiene el inventario y las decisiones). Versión 2026-07-28 con el SDK oficial 2.6.0 (`mcp/modern.ts`); las anteriores siguen en `mcp/legacy.ts`, temporal.
- **Permisos por capacidad** (`core/connections/scopes.ts`): cuatro básicos y `mcp:source:read` aparte, apagado. Las aplicaciones ya conectadas conservan los básicos sin código. Migración 10: `app_connections.scopes` y columnas de actividad en `security_events`.
- **Una sola puerta** (`mcp/gate.ts`): permiso, límite, tool del dominio en el espacio de la cuenta, y nota.
- **Proyección segura** (`mcp/projection/`): la aplicación de IA recibe un resultado construido campo por campo y validado con un modelo cerrado, nunca el original censurado. Sin `mcp:source:read` no sale texto libre de errores, logs ni análisis.
- **CIMD preferido, DCR de respaldo** (`core/connections/client-identity.ts`).
- **Una conexión por aplicación** (`app_grants`, `app_connections`, `app_consents`; migración 11), con historial de lo permitido.
- **`RateLimitStore`**: el recuento de límites se puede cambiar; hoy en memoria.
- **Settings → Activity** con filtros por aplicación, operación y resultado.
- `toolRunner` ya no enseña a la IA los mensajes de errores internos, tampoco en AI Insights.
- **Vuelta atrás:** 1.34.x no arranca sobre el esquema 11; `docs/rollback-1.35.0.sql` devuelve la base al 9 sin desconectar aplicaciones (probado con el 1.34.1 real, ida y vuelta).
- **CIMD contra SSRF:** batería propia (`client-identity-network.test.ts`); solo puerto 443.
- **Disconnect app** dice cuántas sesiones termina.
- **Staging público** (`docs/STAGING.md`, `e2e/staging/prepare.mjs`): rama de Neon, sin S3, sin correo y con otra clave.
- **Comprobado con clientes reales** (Claude Code, Codex y OpenCode; modelo simulado) en una copia local: conectar, listar, llamar, renovar, pedir código, quitarlo y desconectar. Codex descubrió una fila duplicada al alternar DCR y CIMD, ya corregida. **Sin comprobar:** VS Code/Copilot, Antigravity y Claude web y de escritorio, que necesitan la dirección publicada.

### 1.34.1 — 2026-12-27 (rama `feat/qualnexa-agent-dispatch`, publicada en Render el 2026-12-27; sin cambios en el Agent)

- **Settings → Sign-in rediseñado** (`SignInSettings.tsx`): un proveedor a la vez, en tres pasos (crear la app, pegar ID y secret, comprobar con la propia cuenta). Los campos llevan el nombre que les da cada proveedor (GitHub ahora dice "Redirect URI") y la dirección se ve completa. Avisa si el ID no parece de ese proveedor y no deja guardar solo uno de los dos.
- **Menú de Settings** con iconos y resaltado que se desliza; **Appearance** con una vista de cada tema.

### 1.34.0 — 2026-12-27 (rama `feat/qualnexa-agent-dispatch`, publicada en Render el 2026-12-27; sin cambios en el Agent)

- **Entrada con Google y GitHub** (spec `team-accounts`): botones principales en login, registro e invitación. La identidad es el identificador del proveedor: una cuenta en uso ya no se une sola por email, se conecta en Settings → Profile. Con registro abierto y un proveedor configurado, no se crean cuentas con contraseña.
- **Límites por espacio** (spec `space-limits`, `core/workspaces/limits.ts`): 5 proyectos, 2 equipos, 200 ejecuciones al mes, 1 a la vez, 500 MB, 14 días, 10 MB de log. Se cuentan sobre los datos reales y se comprueban en el servidor; el espacio inicial no tiene. El dueño los cambia en Settings → Limits y cada espacio ve su uso en Settings → Usage.
- **Migración 8:** `executions.files_bytes`; las anteriores se rellenan solas la primera vez que se pide.
- **Corregido:** la invitación para compartir decía que se empezaba con proyectos propios.
- **Actividad** (spec `security-activity`, migración 9): Settings → Activity muestra accesos, altas, cambios y límites durante 90 días. El dueño ve también las altas, los rechazos y los límites de otros espacios. No se guardan secretos ni emails escritos por desconocidos.
- Settings → Sign-in explica los pasos para las credenciales de Google y GitHub.
- El registro sigue cerrado. Falta probar con credenciales reales y dos cuentas reales, y que el dueño lo abra. Probado con proveedores simulados.

### 1.33.0 — 2026-12-27 (rama `feat/qualnexa-agent-dispatch`, publicada en Render el 2026-12-27; sin cambios en el Agent)

- **Cada cuenta tiene su espacio** (spec `private-spaces`): proyectos, ejecuciones, IA, avisos, equipos, tokens y ajustes de uno no existen para los demás (404). `WorkspaceId` es un parámetro obligatorio de los stores (`core/workspaces/workspace.ts`); lo que no lo pide se llama `…OfAnySpace` y es solo para trabajo sin sesión.
- **Migración 7:** lo que había y sus cuentas quedan juntos en el espacio `initial`. No borra nada. No se vuelve a una versión previa sin restaurar la copia.
- **Dueño de la instalación** (`users.instance_admin`, `ensureOwner` al arrancar): correo, acceso y almacenamiento. No ve los proyectos ajenos.
- **Claves de IA y GitHub:** las del servidor solo valen para el espacio inicial; los demás ponen la suya.
- **Invitar:** con sus propios proyectos (por defecto, solo el dueño) o compartiendo los míos. Los avisos por correo de otros espacios solo llegan a su propia gente: el servicio de correo es del dueño.
- Sin publicar (modo local), las carpetas y herramientas de la máquina son solo del espacio inicial.
- Prueba nueva `api/spaces.test.ts`: recorre todas las rutas publicadas con la cuenta de otro espacio y falla si aparece una sin clasificar. Dos cuentas comprobadas en el navegador.

### 1.32.5 — 2026-12-27 (rama `feat/qualnexa-agent-dispatch`, publicada en Render el 2026-12-27; sin cambios en el Agent)

- **Chat más rápido:** `chatSnapshot` da al modelo los datos básicos con la pregunta (se ahorra la vuelta de pedirlos) y `quick` pide a Gemini `reasoning_effort: minimal`, que solo admite `gemini-4-helium`; si otro lo rechaza, `low`. El chat muestra los segundos mientras espera y al terminar. Sin medir con Gemini real.
- **Portada:** cada capítulo ocupa una pantalla bajo la barra (`100svh`), con tamaños según el alto de la ventana. Los dibujos ya no se vacían en cada vuelta.
- **Marca nueva:** una Q que es un ciclo con el botón de ejecutar. La geometría y los tonos están en `frontend/src/lib/brand.ts` (app, favicon y PDF); por debajo de 40 px se usa el dibujo simple. Azul para la interfaz, cian solo de adorno, violeta solo para la IA; verde, rojo y naranja siguen reservados a los resultados. El ícono del Agent se cambiará en su próxima versión 0.5.x.

### 1.32.4 — 2026-12-27 (rama `feat/qualnexa-agent-dispatch`, publicada en Render el 2026-12-27; sin cambios en el Agent)

- **AI Insights vuelve a donde se estaba** (`lib/remembered.ts`): pestaña, proyecto, periodo, ejecución fallida, conversación y pregunta a medio escribir. Se guarda en `sessionStorage` (solo esa pestaña del navegador) y se borra al cerrar sesión. Un enlace a una ejecución manda hasta que se cambia de pestaña.
- **Descargar en PDF** los tres análisis (Quality summary, Unstable tests y Failure analysis, también desde el reporte de la ejecución): `lib/report-pdf/`, con pdfmake. Se genera en el navegador, sin navegador ni carga en el servidor; pdfmake y las fuentes solo se descargan al pulsar. Los textos fijos salen en el idioma del análisis y las gráficas, de `/api/analytics/reports`, el job y el historial del test. `text-align` justificado solo si las líneas se llenan. Fuentes Inter y JetBrains Mono (OFL; a la segunda se le quitaron las ligaduras y se le añadió U+200B).
- **PDF sin ambigüedades**: nombre corto (`cypress-e2e-calidad-2026-12-27.pdf`), fecha y hora de cada ejecución con su id y la zona horaria, resultado de la última, "1 de 2" en vez de solo el porcentaje, partes de la salud y error real de cada fallo. `/api/analytics/{reports,dashboard}` aceptan `until`: los números son los del momento del análisis, los mismos que vio la IA.
- Cambiar el periodo ya no salta a otro proyecto, y el análisis de fallos ya no muestra "No failed" mientras carga.

### 1.32.3 — 2026-12-27 (rama `feat/qualnexa-agent-dispatch`, publicada en Render el 2026-12-27; solo cambia la web)

- **Resumen de calidad y tests inestables por proyecto**: antes mezclaban todos los proyectos y una salud general de 93 escondía uno al 0 %. `POST /api/ai/analyses` pide `projectId`; el sujeto guardado es `project:<id>:days:<n>`, así que los resúmenes generales anteriores ya no se muestran.
- Lista de proyectos a la izquierda (primero los que fallan) y a la derecha el elegido, con la misma cuadrícula que el análisis de fallos (`PeriodPanels.tsx`, `AnalysisParts.tsx`). Cada proyecto trae sus tests inestables en `projects[].unstable`.

### 1.32.2 — 2026-12-27 (rama `feat/qualnexa-agent-dispatch`, publicada en Render el 2026-12-27; solo cambia la web)

- **Vista del análisis en una sola cuadrícula** (`TriageResult.tsx`, `analysis.css`): resumen, franja con causa, certeza, responsable y riesgo, y filas con el título a la izquierda y el contenido a la derecha. Texto justificado desde 720 px, con cortes de palabra según el idioma (`lib/text-language.ts`); en móvil, alineado a la izquierda. Con un solo fallo va todo en una tarjeta.
- El código dentro del texto ya no lleva recuadro. El tiempo del análisis se ve sin abrir los detalles.

### 1.32.1 — 2026-12-27 (rama `feat/qualnexa-agent-dispatch`, publicada en Render el 2026-12-27; solo cambia la web)

- **Análisis más rápido:** a Gemini se le pide `reasoning_effort: low` (`reasoning` en el catálogo); los modelos Gemini 4 razonan al máximo por defecto y no se puede apagar. Si el modelo lo rechaza, se repite sin él. La comparación con la última ejecución buena va en el contexto inicial, con dos rondas de consultas como máximo (antes cinco), y se piden respuestas más cortas.
- **El resumen se ve mientras se escribe** (`draft` en el análisis), con los pasos del analista (`Investigation.tsx`).
- **Vista del análisis rediseñada** (`TriageResult.tsx`, `analysis.css`): qué pasó, por qué, cómo arreglarlo en pasos y evidencia. Animaciones solo en CSS.
- La prueba de conexión se corta a los 40 s con un mensaje claro, y "Failed to fetch" pasa a decir que se perdió la conexión.
- Sin medir con Gemini real: el tiempo depende de su modelo y de su carga.

### 1.32.0 — 2026-12-27 (rama `feat/qualnexa-agent-dispatch`, publicada en Render el 2026-12-27; solo cambia la web)

- **Agente analista con skills** (`core/ai/agents/analyst-agent.ts`): el triage deja de ser una sola llamada; investiga con 7 herramientas de solo lectura (nueva: `compare_with_last_passed`) y puede abrir más skills. Si no termina, concluye con una respuesta estructurada.
- **Skills:** por herramienta en `adapters/ai/skills/framework-skills.ts` (Cypress, Playwright, Selenium, Serenity/Cucumber, Karate, REST Assured, Pytest, Appium) y por trabajo en `core/ai/skills/task-skills.ts`. Son módulos TS porque el build es `tsc`. Se aplican también a los tests inestables, el briefing y el chat.
- **Se activa solo** al fallar una ejecución (`AiService.analyzeFinished`), de una en una, con límite en 24 horas (Settings → AI provider → Analyst). El análisis se ve dentro del reporte (`RunAnalysis.tsx`), con las skills usadas y lo consultado.
- **Reglas del equipo** (`QUALNEXA_AI_TEAM_RULES`, tipo de ajuste nuevo `text`).
- Probado con un servidor que imita a OpenAI; falta verlo con una clave real.

### 1.31.2 — 2026-12-27 (rama `feat/qualnexa-agent-dispatch`, publicada en Render el 2026-12-27; solo cambia la web)

- **El chat sin clave ya no parece desconectado** (`ChatStart.tsx`): primero muestra la aplicación de IA conectada, con "Ask in Claude" y la pregunta para copiar (con la ejecución, si se llega desde "Ask about this run"); debajo, el chat dentro de Qualnexa como opcional.
- La ventana de claves empieza por Gemini y Copilot, y avisa de que los planes Claude Pro/Max y ChatGPT no sirven ahí.
- `claude.ai/new?q=` no está documentado: si dejara de rellenar la pregunta, queda el botón de copiar.

### 1.31.1 — 2026-12-27 (rama `feat/qualnexa-agent-dispatch`, publicada en Render el 2026-12-27; solo cambia la web)

- **"Your AI apps" dice cuándo la aplicación ya está conectada:** los pasos se cambian por "Claude is connected" con una pregunta de ejemplo (`lib/ai-apps.ts` reconoce cada aplicación por el nombre que da). La lista se actualiza al volver a la pestaña y cada 4 segundos.
- Los pasos de Claude siguen su página actual, que se llama Plugins. La dirección del navegador conserva la pestaña abierta.
- **Comprobado por el usuario en Render:** Claude (plan Pro) se conecta con Allow.

### 1.31.0 — 2026-12-27 (rama `feat/qualnexa-agent-dispatch`, publicada en Render el 2026-12-27; solo cambia la web)

- **Chat nuevo en AI Insights** (`components/ai/ChatPanel.tsx`, `ai-chat.css`): la respuesta aparece mientras se escribe (SSE en `/api/ai/conversations/:id/live`), se puede detener, y se elige la IA junto a la pregunta. Las conversaciones son de cada persona.
- **Conexión guiada de la IA** (`ConnectAiDialog.tsx`): Claude, OpenAI, Gemini y GitHub Copilot; clave, modelo y una pregunta de comprobación. La primera que se conecta es también la de los análisis; las demás se guardan en `QUALNEXA_AI_MODELS`.
- **GitHub Copilot** con su SDK oficial (`copilot-provider.ts`, dependencia opcional fijada en 1.0.34, unos 200 MB en disco y 46 MB de memoria en reposo). Lanza su propio proceso en modo vacío. Es la única excepción a no lanzar procesos en la web publicada, y no ejecuta nada de los proyectos.
- **"Ask about this run"** en el informe de cada ejecución terminada.
- **Qualnexa por MCP** (`mcp-routes.ts`, `core/connections/app-connections.ts`, tabla `app_connections`): Claude, Codex, Copilot en VS Code y Antigravity leen Qualnexa con el plan de cada persona. Permiso con Allow, solo lectura, se desconecta desde "Your AI apps".
- **Por qué dos caminos:** Claude Pro/Max y Antigravity no permiten usar su cuenta desde aplicaciones de terceros, así que en el chat van con clave de API y con su plan entran por MCP.
- **Comprobado:** pruebas del backend y del frontend, recorrido en navegador con un servidor local que imita a OpenAI, y conexión, lectura y renovación con los dos clientes oficiales de MCP. **Sin comprobar:** proveedores reales con clave real, y las aplicaciones Claude, Codex, VS Code y Antigravity.

### 1.30.5 — 2026-12-27 (rama `feat/qualnexa-agent-dispatch`, publicada en Render el 2026-12-27; solo cambia la web)

- Integraciones rediseñada: separa los pipelines (GitHub Actions, GitLab, Jenkins u otro) de los proyectos de una computadora, que no necesitan llave. Conectar un pipeline son cuatro pasos (dónde corre, su llave y dónde guardarla, qué pegar según la herramienta, esperar el primer resultado) y la página cambia sola cuando llega. `GET /api/integrations` da el estado; hubo que añadirla a la lista de `hosted-guard.ts`. El script de publicación busca también el HTML en `target/reports`. Probado en local con el script real y una copia de REST Assured (16 tests); no con un pipeline real de GitHub, GitLab o Jenkins.

### 1.30.4 — 2026-12-27 (rama `feat/qualnexa-agent-dispatch`, publicada en Render el 2026-12-27; solo cambia la web)

- **Reportes con estilos de internet** (`report-routes.ts`): ExtentReports salía sin diseño porque la política de la página bloqueaba sus CDN. Se permiten estilos, scripts, fuentes e imágenes de una lista de bibliotecas públicas; `connect-src` sigue cerrado y la página sigue aislada de la sesión.

### 1.30.3 — 2026-12-27 (rama `feat/qualnexa-agent-dispatch`, solo cambia el Agent)

- **La ventana de carpetas a veces no respondía al abrirse** (`panel.rs`): el Agent quedaba activo y su ventana sin foco, y macOS ignora que se vuelva a pedir. Al abrirse se comprueba y se recupera. El estado se reprodujo en una app de prueba; en el uso real lo confirma el usuario.
- **Reporte HTML en cualquier carpeta** (`artifact-harvester.ts`): si no está en las habituales, se buscan las páginas que escribió esa ejecución (p. ej. `target/reports/extent-report.html` de ExtentReports). Agent y motor 0.5.2.

### 1.30.2 — 2026-12-27 (rama `feat/qualnexa-agent-dispatch`, publicada en Render el 2026-12-27; solo cambia la web)

- **Login con animación propia** (`auth/AuthOrbit.tsx`): los frameworks giran alrededor de Qualnexa y las ejecuciones se cierran en un resultado. La portada conserva la suya. El panel mide siempre el alto de la ventana y el cuadro queda centrado; antes el dibujo hacía la página más alta y lo empujaba hacia abajo.

### 1.30.1 — 2026-12-27 (rama `feat/qualnexa-agent-dispatch`, solo cambia el Agent)

- **Certificados del sistema en Java** (`environment/java-trust.ts`): en una red que inspecciona el tráfico, los proyectos Java fallaban con `PKIX path building failed`. Se crea en `~/.qualnexa/tools/java-trust` un almacén con los de Java más los del sistema y se pasa por `JAVA_TOOL_OPTIONS`. No se toca Java ni el proyecto. Comprobado en macOS con los 17 tests de una copia de `restful-booker-restassured`. Agent y motor 0.5.1.

### 1.30.0 — 2026-12-27 (rama `feat/qualnexa-agent-dispatch`, publicada en Render el 2026-12-27)

- **Cualquier tipo de proyecto.** Antes solo Serenity, Karate, Playwright y Pytest; el resto se rechazaba. Ahora también Cypress, WebdriverIO/Appium, Jest, Vitest, Mocha, Cucumber.js (`js-framework-adapter.ts`), JUnit y TestNG con Selenium, REST Assured o Appium y Cucumber sin Serenity (`java-framework-adapter.ts`). Pytest se reconoce también por `conftest.py`, `requirements-*.txt` y similares.
- **Cypress no sabe ejecutar un solo test:** `node-scripts.ts` le da un archivo de soporte temporal que carga el del proyecto y registra solo los elegidos. Se usa su API, no otro reporter: cambiarlo rompía el reporte del proyecto.
- **Etiquetas en Java:** se nombran los tests que las tienen, así vale igual en JUnit 4, 5 y TestNG, con Maven y Gradle.
- **Proyectos desconocidos** (`command-framework-adapter.ts`, id `commands`): se ejecutan con sus propios comandos (npm, Robot Framework, Behave, .NET, Go, Ruby, PHP). El equipo solo acepta un comando leído del proyecto. Sin JUnit XML queda `NO_RESULTS`.
- **Comprobado en macOS** con el motor y copias: `cypress-e2e`, `restful-booker-restassured`, y muestras de Jest, Vitest, Mocha, WebdriverIO con Chrome, Cucumber.js, TestNG, JUnit 5 con Gradle, Robot y npm. Sin probar: Appium con un dispositivo, Behave, .NET, Go, Ruby, PHP, Windows y Linux.
- **Limitaciones:** Appium necesita su servidor y un dispositivo; .NET, Go, Ruby y PHP usan lo instalado y no se preparan. Los tests generados en bucles no salen en la lista, pero se ejecutan con su archivo.
- Agent y motor 0.5.0.

### 1.29.1 — 2026-12-26 (rama `feat/qualnexa-agent-dispatch`, solo cambia el Agent)

- **Sin la ventana del llavero.** Al reemplazar el Agent, macOS pedía la contraseña del Mac: sin firma de Apple cada compilación es otra aplicación y leía la clave de la anterior. Ahora cada una solo busca la suya (`vault.rs`, cuenta con la huella del programa) y se permite de nuevo en la web, como el mismo equipo. Agent 0.4.1; el motor sigue en 0.4.0. La clave anterior queda en el llavero y deja de valer al permitir la nueva.

### 1.29.0 — 2026-12-26 (rama `feat/qualnexa-agent-dispatch`, publicada en Render el 2026-12-26)

- **Entornos:** siempre se leyeron del repositorio; el campo era un `datalist`, que filtra por lo escrito y solo mostraba `default`. Ahora es una lista, con "Another one…" para escribir otro.
- **Preguntas a un equipo** (protocolo de ejecutor 4, `Question`): `TOOLS` y `READ_TEST`. Viajan por `/next`, o en la respuesta de `/events` si está ejecutando; la respuesta llega por `POST /api/runner/v1/answers` y solo está en memoria. Un Agent anterior sigue ejecutando y la página pide actualizarlo.
- **Gherkin** de los proyectos de un equipo, en el árbol de tests. En el resultado, los pasos de Serenity salen de sus `<hash>.json` dentro del ZIP del reporte (`results/serenity-report.ts`), al recibirlo: valen también con un Agent anterior. En una ejecución de una Qualnexa local los resultados de Serenity siguen sin pasos.
- **Herramientas del equipo** (`environment/computer-tools.ts`) en el Dashboard y en Settings → Computers.
- **Versión por ejecución** (`toolVersions`, `core/project/tool-versions.ts`): se usa la instalada o se descarga y se borra al terminar (`toolchain/only-this-run.ts`). La que declara el proyecto se descarga una vez y se conserva. Si el equipo se apaga a mitad, lo descargado puede quedar en `~/.qualnexa/tools`.
- Agent y motor 0.4.0. Comprobado en macOS con una copia de `serenity-screenplay`; Windows y Linux, sin probar.

### 1.28.2 — 2026-12-26 (rama `feat/qualnexa-agent-dispatch`, publicada en Render el 2026-12-26)

- **La ventana de carpetas quedaba detrás de Chrome:** macOS no deja pasar al frente a una app en segundo plano. Ahora tiene nivel de ventana propio. Al desconectar se cierra; antes seguía abierta y bloqueaba las siguientes.
- **Allow en la misma pestaña.** La web abre `qualnexa://connect?request=…&browser=…` y busca la petición con ese identificador (`POST /api/runners/pairings/find`, solo `ADMIN`). El identificador no es una credencial: permitir sigue pidiendo un administrador. El Agent no muestra su ventana ni abre otro navegador, y recuerda en cuál se usa Qualnexa para sus propios botones.
- Connect justo tras Disconnect funciona aunque el Agent aún no lo sepa.
- El Agent se entrega en una carpeta estable: macOS no registra `qualnexa://` de una app en `/private/tmp`.

### 1.28.1 — 2026-12-26 (rama `feat/qualnexa-agent-dispatch`, publicada en Render el 2026-12-26)

- Rediseño pedido por el usuario: entrada con el dibujo animado de la portada (sin el texto "Private space") y Settings → Computers con los proyectos de cada equipo y **Add a project**. Se quitó de la página la conexión con comando o código; el ejecutor por terminal sigue en el backend.
- **Conectar de nuevo.** Tras Disconnect, el Agent seguía oculto y la web no podía despertarlo. Connect abre `qualnexa://connect` (solo macOS; en Windows y Linux falta registrar la dirección y la web indica abrir el Agent).
- La página abierta desde hace días se recarga al volver a ella si hay versión nueva (`lib/fresh-page.ts`): el usuario veía una pantalla ya retirada.
- El Agent muestra "Starting…" mientras el sistema le da la credencial. Las pruebas las hace el usuario, por decisión suya; solo se compiló y se miraron las pantallas.

### 1.28.0 — 2026-12-26 (rama `feat/qualnexa-agent-dispatch`, publicada en Render el 2026-12-26)

- **Los proyectos de un equipo con Agent se cargan y se ejecutan desde la web.** Tras Allow, la ventana del Agent se cierra sola y sigue en segundo plano; la web lleva a elegir la carpeta (pedido del usuario). El Agent ya no elige carpetas por su cuenta.
- Trabaja el motor (0.3.0, protocolo 2) con el mismo código que el método anterior (`runner/work-session.ts`). La credencial le llega por su entrada estándar y solo está en memoria.
- Si muere el motor, la ejecución acaba en ERROR al momento; si se cierra el Agent, en CANCELLED. No se reanuda nada.
- En macOS, el selector de carpetas se abre con AppKit: el del plugin de Tauri volvía a mostrar la ventana del Agent.
- Probado en macOS arm64: `e2e/agent_dispatch_e2e.mjs` con pytest, Playwright y Karate, y la ventana real. **Pendiente, al final de todo por decisión del usuario:** los cuatro sistemas (`agent-app.yml`). Hasta entonces los commits de esta rama llevan `[skip ci]`. Change archivado `agent-dispatch`.

### 1.27.1 — 2026-12-26 (rama `feat/qualnexa-agent-pairing`, publicada en Render el 2026-12-26 con la 1.28.0)

- Settings → Computers: un equipo desconectado dice cómo volver a conectarlo desde el Agent. El método anterior queda plegado y con otro nombre: su botón parecía el de volver a conectar y abría el Qualnexa local.
- Ventana del Agent rediseñada con los colores de la web, en claro y oscuro: el equipo y Qualnexa unidos por una línea animada que cuenta el estado (pedir permiso, conectado, reintentando, desconectado). Solo anima `transform` y `opacity`, y respeta `prefers-reduced-motion`.

### 1.27.0 — 2026-12-26 (rama `feat/qualnexa-agent-pairing`, publicada en Render el 2026-12-26)

- El Agent se conecta con Allow, sin copiar nada: abre el navegador, un administrador lo permite y queda enlazado. Contrato en `agent/CLOUD.md`.
- El equipo del Agent es una fila de `runners`, con `device_id` propio. La credencial la crea el Agent; la nube solo guarda su hash y el equipo la guarda en el llavero del sistema.
- Presencia por heartbeat (20 s, límite 60 s), en memoria para no despertar la base. El estado del motor va aparte.
- Settings → Computers pasa a tabla. Los equipos revocados con Agent siguen visibles.
- Corregido: un token que se buscaba justo mientras se desconectaba su equipo podía seguir valiendo hasta reiniciar.
- Probado con la ventana real en macOS arm64 (a mano) y en Linux (`e2e/agent_window_e2e.mjs`), y con el almacén seguro de los cuatro sistemas (`e2e/agent_pairing_e2e.mjs`). Change archivado `agent-pairing`.
- Probado contra Render con la ventana real en macOS arm64: Allow, motor muerto, Retry, cerrar, reabrir y desconectar. El Agent todavía no ejecuta desde la nube.

### 1.26.0 — 2026-12-26 (rama `feat/qualnexa-agent-tauri`, publicada en Render el 2026-12-26)
- **Primera vertical de Qualnexa Agent** (`agent/app/`, Tauri 2): abre, lanza el motor, comprueba la versión del protocolo, deja elegir una carpeta con la ventana del sistema y muestra framework, runtime, build tool y tests encontrados. Tauri no descubre ni ejecuta nada. Change archivado `2026-12-26-agent-window`.
- **Motor 0.2.0:** modo `ipc`, JSON por líneas en stdin/stdout con `protocolVersion` 1 (`agent/IPC.md`, `runner/ipc.ts`). El log va por stderr. Sin puertos.
- **Una sola carpeta autorizada**, guardada con su ruta real. Tauri y el motor la comprueban por separado; un enlace que lleve fuera hace que se rechace la carpeta. No se admite el disco entero ni la carpeta personal.
- **El motor nunca queda vivo:** termina cuando se cierra su entrada, también si se mata el Agent. Si muere él, la ventana lo dice y ofrece Retry.
- Probado a mano en macOS arm64 con un proyecto real (Playwright, 86 tests en 27 specs). CI en verde en los cuatro sistemas (`.github/workflows/agent-app.yml`): compila, pasa las pruebas con el motor real, abre, cierra y mata la app. La ventana del sistema solo se ha usado en macOS arm64.
- Falta: Allow, estado en la nube, ejecutar desde la app, bandeja, instaladores, actualizaciones.

### 1.25.0 — 2026-12-26
- **Motor empaquetado con el Node.js oficial** (`agent/`, 26.15.1): base del futuro Qualnexa Agent (Tauri 2 + este motor). Paquetes para macOS arm64 y x64, Windows x64 y Linux x64, de 45 a 57 MB. Mismo código que `npm run runner -- start`; sin cambios en ejecuciones, API ni página. Change archivado `2026-12-26-package-engine`.
- El paquete confía en los certificados del sistema: en redes de empresa, el Node.js de nodejs.org no podía descargar Gradle y el de Homebrew sí.
- **Probado en equipos reales sin Node.js en el PATH** (`.github/workflows/engine.yml`): Pytest, Playwright, selección, cancelación y contenido en macOS arm64 e Intel, Windows x64 y Linux x64; Karate (Maven y Gradle) en todos menos macOS Intel, que solo lo pasó con Rosetta; Serenity en macOS arm64 y Linux. Mismo resultado que con el ejecutor actual.
- **La nube es la única fuente de verdad.** La base embebida (PGlite) del ejecutor existe porque `ExecutionService` escribe en PostgreSQL, y ahora vive solo en memoria. Los archivos se borran cuando la nube responde `accepted: true`; si no, quedan 7 días en `data/work/<executionId>/` (`runner/work.ts`), sin reenviarse. Al arrancar se borra la base en disco de versiones anteriores. Change archivado `2026-12-26-engine-temporary-state`.
- **Si el motor muere, mueren sus tests.** Windows: Job Object con `KILL_ON_JOB_CLOSE` (`runner/windows-job.ts`, con `node:ffi`, experimental, del Node.js fijado en el paquete); el propio sistema cierra el árbol. macOS y Linux: grupo de procesos y un vigilante que espera el cierre de una tubería (`runner/guarded-executor.ts`). Gradle se ejecuta sin daemon (`GRADLE_OPTS`), porque el suyo sale del grupo y espera horas. Un proceso que salga de su grupo a propósito no se cierra en macOS ni Linux. La nube deja la ejecución en `ERROR`.
- **Una ejecución corre una sola vez:** el `executionId` se anota en `data/attempts/` antes de lanzar nada y se recuerda 90 días. Change archivado `2026-12-26-engine-run-once`. Pruebas: `runner/crash.test.ts`, `runner/runner.test.ts` y el smoke del paquete.
- **La ventana para elegir carpeta (`folder-picker.ts`) no entra en el paquete:** falla en el Mac de CI y la reemplazará la de Tauri. `npm run runner` la conserva.
- Decisiones: sin firmas de pago, SEA, pg-boss ni Grafana. SEA no admite macOS x64.

### 1.24.0 — 2026-12-26
- **Elegir la carpeta en el explorador de archivos** desde la página publicada: la página lo pide, el equipo conectado abre su ventana (`runner/folder-picker.ts`: `osascript`, `IFileOpenDialog` o `zenity`/`kdialog`) y añade el proyecto. La conexión se hace dentro de Add project y no pide carpeta. Change archivado `2026-12-26-choose-folder-window`.
- **Conectar el equipo con un clic:** **Connect this computer** abre `/connect-computer` en la Qualnexa local (puerto 8080), y **Allow** deja instalado el ejecutor (`runner/setup.ts`, `api/this-computer-routes.ts`). Esa ventana no existe en la publicada. El comando queda como alternativa. Change archivado `2026-12-26-allow-this-computer`.
- El equipo necesita tener Qualnexa abierta esa primera vez: una página web no puede ejecutar programas en un equipo por sí sola.
- GitHub Actions prueba con Node 26, el de `render.yaml`. Con Node 24.24, `backup.test.ts` cerró Node dos veces por un error interno de V8 (`jit_page`), una en Linux y otra en Windows.

### 1.23.1 — 2026-12-26
- Los pasos Gherkin de una ejecución se muestran como en su archivo `.feature` (`GherkinSteps.tsx`): letra de código, colores por palabra, tags y `Scenario:`, con el resultado al margen y la duración a la derecha. Usa el mismo coloreado que la vista del código del test (`CodeTokens.tsx`).

### 1.23.0 — 2026-12-26
- **Probado en Windows y Linux reales** (`.github/workflows/platforms.yml`, en cada subida a una rama `feat/`): tests, build, Pytest, Playwright y Karate con Maven y Gradle sin herramientas instaladas, un solo test, y un equipo conectado a una copia publicada. Change archivado `2026-12-26-platform-and-load`.
- Corregido: rutas con `\` en Windows, un solo test con Gradle (se ejecutaban todos o ninguno), resultados de Karate 1 sin enlazar, `uninstall` que no detenía el ejecutor en Windows.
- **Carga con k6, Gatling y Locust** (`perf/`, 800 ejecuciones de 40 tests). Con 300 usuarios en macOS y k6, de 652 a 8 ms (95 %) y de 1282 a 228 MB. Con 1000 usuarios, sin fallos: 95 % bajo 36 ms en macOS y bajo 288 ms en Windows. **No mide Render gratis** (0,1 CPU y 512 MB): allí caben muchos menos.

### 1.22.0 — 2026-12-26
- **El equipo ya no necesita tener las herramientas:** Java en la versión del proyecto, Maven, Gradle, Node.js, pnpm, Yarn, Python y Pytest se preparan al ejecutar, en local y en los equipos conectados. Change archivado `2026-12-26-tool-provisioning`.
- Corregido: con Yarn 1, Playwright no recibía sus opciones y la ejecución quedaba sin resultados.
- Verificado en macOS con un PATH vacío de herramientas: Karate con Maven (Java 25) y Gradle (Java 17), `serenity-screenplay` (login, Java 11), Pytest con requirements, pyproject y Poetry, Playwright con npm, pnpm (Node 22) y Yarn, y desde la página con un equipo conectado. Windows y Linux: ver 1.23.0.
- Tras actualizar: `npm --prefix backend install` (dependencias `semver` y `yaml`).

### 1.21.0 — 2026-12-26
- **Run en GitHub Actions desde la página:** clave en Settings → GitHub, conexión de un proyecto a un workflow, seguimiento, cancelación y resultado en la misma ejecución. Change archivado `2026-12-26-github-runs`.
- **Añadir proyectos del equipo desde la página:** se autoriza una carpeta general y se eligen con **Add**.
- Verificado con una copia en modo nube y Chrome: equipo real (añadir, ejecutar y quitar) y un GitHub simulado que usa el script de publicación real. **Sin probar con el GitHub real**: necesita la clave del usuario.
- Un equipo con la versión 1.20.0 sigue ejecutando, pero no ofrece proyectos hasta actualizar su carpeta de Qualnexa.

### 1.20.0 — 2026-12-26
- **Ejecutar desde la página publicada, en el equipo del usuario y sin GitHub:** se conecta una vez con un código (Settings → Computers), arranca con la sesión y ejecuta solo las carpetas compartidas. Change archivado `2026-12-26-connected-computers`.
- Verificado con una copia en modo nube (PostgreSQL y S3) y `serenity-screenplay` real, entorno `ci`: login por feature con su reporte, también desde el botón y con el entorno exacto del arranque automático de macOS; cancelar, parar el ejecutor, esperar con el equipo apagado y reiniciar Qualnexa a mitad de una ejecución.
- Pendiente: instalar el arranque automático en el Mac del usuario (lo hace él con el comando) y publicarlo.

### 1.19.1 — 2026-12-26
- **Serenity/Cucumber con `tags = "${tags}"` en el runner:** ejecutar todo, una feature o un scenario daba 0 tests (`NO_RESULTS`). Ahora se envía `cucumber.filter.tags` con una expresión que cumplen todos, salvo que el proyecto tenga un filtro real. Un valor vacío no sirve: Cucumber lo ignora. Change archivado `2026-12-26-cucumber-runner-tags`.
- Verificado con `serenity-screenplay` (Java 17, Chrome headless, entorno `ci`): login por feature, por scenario y por `@Login`. "Run all tests" solo con tests automáticos, porque `@NuevoUsuario` crea usuarios en una web pública.
- Copia local de `serenity-screenplay` en `~/Proyecto_automatizacion/`. Su `serenity.conf`, en un repositorio público, contiene una credencial de BrowserStack: el usuario debe cambiarla.

### 1.19.0 — 2026-12-26
- **Los reportes HTML se abren en Qualnexa** (botón "HTML report"), aislados de la sesión (`sandbox`) y con un pase firmado de 8 h. El script de publicación busca y envía el reporte solo: los pipelines existentes no cambian. Change archivado `2026-12-26-open-ci-reports`.
- Karate 2 escribe tiempo 0 en su JUnit: el tiempo, las etiquetas y los pasos salen de su reporte (`results/karate-report.ts`).
- El histórico de un test ya no se corta al cambiar de línea; los ejemplos de un outline se distinguen y uno que falla no queda tapado por otro que pasa.
- Corregido en el repaso: revocar tokens respondía 400; los proyectos sin código mostraban "0 tests" y una pestaña vacía; "Custom command" en ejecuciones de CI; los pasos de Karate perdían su palabra clave; textos de IA que pedían comandos en el servidor.
- Verificado en Chrome contra una copia en modo nube (PostgreSQL y S3) y otra local con una ejecución real de Karate: escritorio, móvil, claro y oscuro.
- Primer proyecto real conectado: `aematosy/karate_v2_demo` publica desde GitHub Actions. Sus ejecuciones anteriores a esta versión no tienen reporte.

### 1.18.0 — 2026-12-26
- **Landing rehecha** (el usuario la veía estática y pequeña): portada oscura animada, cinta de frameworks, una ilustración animada por sección y tamaños fluidos de 320 a 2560 px. Solo CSS, sin dependencias. Change archivado `2026-12-26-landing-motion`.
- Verificado en Chrome: 60 fps (también con la CPU 4 veces más lenta en móvil), sin desbordamiento, claro, oscuro y movimiento reducido.

### 1.17.0 — 2026-12-26
- **La página de presentación vuelve a la versión publicada** (pedido del usuario; sustituye la decisión de abrir directamente el acceso). Tiene textos propios: los resultados llegan desde el CI y no se ofrece ejecutar tests. Change archivado `2026-12-26-hosted-landing`.
- Verificado: servida con las cabeceras de seguridad de la nube, en escritorio, móvil y modo oscuro.

### 1.16.2 — 2026-12-26
- **Paquetes con avisos de seguridad actualizados:** `npm audit` pasa de 8 a 0. Vite 8.4.6 y semver 7.8.6. `overrides` en `backend/package.json`: `exceljs` usa `unzipper` 0.12 y `uuid` 11, y `archiver` usa `readdir-glob` 4, porque sus versiones publicadas piden las antiguas. Quitar cada uno cuando el paquete se actualice.
- En Render: arranque desde `main`, base y escritura en el almacén de Neon comprobados; una `cf-connecting-ip` falsa la rechaza Cloudflare con 403.
- Verificado: instalación limpia, 264 tests de backend (incluye leer y escribir Excel) y 36 de frontend, zip de reportes y web en el navegador.

### 1.16.1 — 2026-12-25
- **Archivos en Neon Object Storage** en vez de Cloudflare R2, que pide tarjeta (decisión del usuario). El listado de archivos avanza con `continuation-token`, porque Neon no documenta `start-after`. `render.yaml` fija `QUALNEXA_S3_REGION=us-east-1`. R2 sigue sirviendo.
- El usuario ya creó el proyecto de Neon (N. Virginia) y guardó la dirección de conexión, que lleva `-pooler`: quitarlo al ponerla en Render. Datos y copias quedan en la misma cuenta: descargar una copia de vez en cuando.
- Sin probar todavía contra Neon real.
- Código en GitHub (repositorio público). Primero se publicó desde `fix/false-green-results`; el 2026-12-26 el usuario pidió que todo salga de `main`.

### 1.16.0 — 2026-12-25
- **Fallo de seguridad corregido, también en local:** escribir la dirección codificada (`/%61pi/projects`) saltaba el inicio de sesión y la comprobación de origen en toda la API. Existía desde que hay cuentas.
- **Modo nube** (fase 4 de `docs/PLAN_NUBE.md`, un solo equipo): sin ejecución local, carpetas, subidas ni edición; la interfaz guía hacia el CI y abre en el acceso, sin landing (recuperada en 1.17.0). Un servicio sirve web y API con cabeceras de seguridad. No arranca si falta configuración y dice cuál.
- **Invitaciones:** se conservan aunque el correo falle y dan un enlace para copiar.
- **CI:** límite de 30 publicaciones por minuto y proyecto en la nube; el script reintenta cerca de 3 minutos sin duplicar.
- **Copias:** una al día en el almacén, las 7 últimas; `npm --prefix backend run restore` restaura en una base vacía.
- `render.yaml` y guía `docs/PUBLICAR.md`. Dependencia nueva: `@fastify/static`.
- Verificado: 264 tests con la base embebida y con PostgreSQL real (uno de IA fallaba a veces por un cruce del propio test; corregido); instalación limpia con los comandos de Render y recorrido de 37 comprobaciones (77 rutas como administrador, invitación, CI con el servidor apagado, disco perdido, restauración); navegador. Change archivado `2026-12-25-hosted-mode`.

### 1.15.0 — 2026-12-25
- **Archivos en la nube** (fase 2 de `docs/PLAN_NUBE.md`): reportes, evidencias y logs en la carpeta de datos o en Cloudflare R2 / S3. Al configurar R2, lo que ya había se sube solo. Descargas siempre por Qualnexa y con sesión.
- **Logs:** al terminar se comprimen y salen de la base; se leen igual, por páginas.
- **Cortes del almacén:** la ejecución conserva su resultado, los archivos se sirven desde el servidor y se suben después. Una publicación de CI espera al intento de subida.
- **Settings → Storage:** dónde están los archivos, aviso si hay algo pendiente y días de conservación (vacío: siempre).
- Verificado: tests con la base embebida y con PostgreSQL real; contra un servidor S3 local: borrar el disco del servidor y descargar los mismos reportes byte a byte, corte del almacén, arranque durante el corte, instalación previa; navegador; E2E de Playwright, Pytest e ingesta. Sin probar: R2 real, Windows y Linux. Change archivado `2026-12-25-artifact-storage`.

### 1.14.0 — 2026-12-25
- **PostgreSQL** (fase 1 de `docs/PLAN_NUBE.md`): cuentas, proyectos, ejecuciones, logs y ajustes en PostgreSQL. Con `DATABASE_URL` usa un servidor; sin ella, uno embebido que llega con `npm install`. SQLite deja de usarse; `import:sqlite` trae una vez los datos anteriores.
- **Cortes:** 503 con mensaje, recuperación sin reiniciar; una ejecución en marcha conserva resultado y logs. La pantalla de entrada espera y reintenta en vez de mostrar la landing.
- **Peticiones simultáneas:** un solo primer `ADMIN`, tokens de un uso, un plan crea una ejecución, un análisis de IA no se paga dos veces y un estado final no vuelve atrás.
- **Cierre ordenado** con `SIGINT`/`SIGTERM`. **Windows:** `npx.cmd`, `mvn.cmd` y `gradlew.bat` se lanzan con `cross-spawn` (sin probar en un Windows real).
- Verificado: 223 tests con la base embebida y otros tantos con PostgreSQL real; corte de la base a mitad de una ejecución; `kill -9`; navegador; E2E de Playwright, Pytest, ingesta y Compare, y parte de la de cuentas. El resto (Karate, Serenity, configuración, ciclo de vida) necesita proyectos que no están en este equipo. Change archivado `2026-12-25-postgres-persistence`.

### 1.13.0 — 2026-12-25
- **Interfaz con más presencia** (solo frontend, sin dependencias nuevas): menú oscuro en ambos temas, fondo con color, tarjetas con relieve y títulos mayores. Animaciones visibles en CSS al entrar en cada pantalla, en filas, tarjetas, botones y menú; se respetan las preferencias de "reducir movimiento".
- **Projects en tarjetas** en lugar de tabla; sin proyectos, Projects y Dashboard muestran una ilustración animada (esquemática, sin cifras) y el siguiente paso.
- Verificado en navegador en claro, oscuro y 375 px. Change archivado `2026-12-25-enliven-interface`.

### 1.12.0 — 2026-12-25
- **Resultados aislados:** artifacts, reporte nativo y pasos de Karate solo incluyen archivos creados o reescritos por la propia ejecución.
- **Cola:** 2 ejecuciones a la vez por defecto y nunca dos en la misma carpeta; las que esperan se ven en `QUEUED` y se pueden cancelar. Repetir un plan por la API devuelve la misma ejecución.
- **Sin verdes engañosos:** todos los tests omitidos → `NO_RESULTS` (y avisa como los reportes con 0 tests); un XML dañado se nombra en el log y la ejecución no sale en verde. También en la ingesta CI.
- **API:** Settings informa de los valores en vigor; los listados traen solo totales (**BREAKING** menor: sin `result.tests`/`failures`; `GET /api/executions/jobs` devuelve 50 resúmenes por defecto, 200 como máximo). Descargas con cualquier nombre de archivo. Un fallo al preparar el comando ahora también notifica.
- Verificado en un backend aislado con Playwright, Pytest, Custom Command e ingesta CI, y la cola en el navegador. Karate solo con tests automáticos; Serenity no se probó. 210 tests de backend, 35 de frontend. Change archivado `2026-12-25-isolate-and-queue-executions`.

### 1.11.0 — 2026-12-25
- **Rediseño de toda la interfaz** (solo frontend, sin dependencias nuevas): sistema visual común en claro y oscuro, menú lateral por grupos con las últimas ejecuciones, cifras en una sola franja, landing y acceso nuevos. Animaciones breves en CSS que respetan "reducir movimiento".
- **Dirección por pantalla:** secciones, proyectos, ejecuciones y pestañas de Settings se pueden recargar, compartir y recorrer con atrás/adelante. Un enlace sin sesión pide iniciar sesión y vuelve a él.
- **Carga por pantalla:** el JavaScript deja de ir en un único archivo de 664 kB; la landing no descarga la aplicación. `doctor` y el resumen de Settings (≈0,8 s cada uno) solo se piden en sus pantallas.
- **Correcciones:** doble clic en Execute lanzaba dos ejecuciones; un error al guardar la configuración no detenía la ejecución; confirmar antes de cargar las preferencias borraba el comando guardado; un comando propio sin programa ejecutaba el detectado; filtros rápidos podían mostrar resultados anteriores; el explorador de carpetas se atascaba con una ruta inexistente; Integrations decía que no había login; Settings mostraba límites de concurrencia que nadie aplica.
- Quitadas del alta de proyectos las opciones GitHub y Bitbucket: clonar repositorios no está implementado.
- Verificado en navegador con Playwright, Pytest e ingesta CI a 1440, 1024 y 375 px. Karate, Serenity, los proveedores de IA y el envío de avisos no se probaron. 194 tests de backend, 35 de frontend. Change archivado `2026-12-25-redesign-interface`.

### 1.10.1 — 2026-12-25
- **Sin falsos verdes en JUnit:** un test con `<failure>`/`<error>` cuenta como fallido aunque el nodo tenga solo texto, esté vacío o se repita (antes salía `PASSED`), y se leen las suites anidadas.
- **Nuevo estado `NO_RESULTS`** (ciclo de vida `COMPLETED`): exit code 0 sin resultados (antes `PASSED`) o con un reporte de 0 tests (antes `ERROR`), también en la ingesta CI. No cuenta en el pass rate; se ve aparte en Dashboard y se filtra en History, Reports y Runs. Las alertas se comportan igual que antes.
- Verificado con un backend aislado: Playwright, Pytest, Custom Command e ingesta CI. Karate y Serenity no se probaron (sus proyectos no están disponibles en este equipo).
- 194 tests de backend, 30 de frontend. Change archivado `2026-12-25-fix-false-green-results`.

### 1.10.0 — 2026-12-08
- **Re-scan de proyectos:** botón "Re-scan" en la página del proyecto (junto a "Run all tests") que vuelve a analizar la carpeta y actualiza catálogo de tests, frameworks, entornos y perfiles conservando `id`, nombre, histórico y preferencias. Muestra el resumen (`3 → 4 tests · +2 · −1`) o el error, y en ese caso mantiene el catálogo anterior. Deshabilitado en proyectos subidos (hay que volver a subirlos) y oculto en los solo-CI.
- Endpoint `POST /api/projects/:id/rescan` (404 si no existe, 400 para uploads, solo-CI o ruta inaccesible sin modificar nada). El manifest guarda `inspectedAt` al registrar y al re-analizar; la página muestra "Last scanned …".
- Verificado con un backend aislado y un proyecto Playwright real: alta con 3 tests, cambio en disco (+2, −1), Re-scan → 4 tests, 2 specs, etiquetas `@smoke`/`@regression`, mismo `id` y Custom Command conservado; con la carpeta movida se muestra el `ENOENT` y el catálogo no cambia.
- 181 tests de backend, 30 de frontend. Change archivado `2026-12-08-add-project-rescan`; spec `project-registry` actualizada.

### 1.9.0 — 2026-12-08
- **Landing pública** (fase 5, completa el roadmap de producto): quien abre Qualnexa sin sesión ve una página de presentación con cabecera, ilustración esquemática (frameworks → Qualnexa → resultados, analytics, IA, alertas), frameworks en dos grupos (adaptador propio: Playwright, Pytest, Karate, Serenity/Cucumber; por comando personalizado: Cypress, JUnit, TestNG, Selenium, Maven, Gradle, npm), 9 funcionalidades, "cómo funciona" en 3 pasos, sección self-hosted y CTA final. Modo claro/oscuro con la preferencia de la app y diseño móvil.
- **CTAs según la política real:** workspace nuevo → "Set up your workspace"; registro abierto → "Create account" + "Sign in"; solo invitación (o política no disponible) → "Sign in" con aviso.
- **Rutas:** `#/login` y `#/signup` abren el formulario en su modo (el hash se mantiene al cambiar de modo); "Qualnexa home" vuelve a la landing; con sesión `#/` abre la app; una sesión caducada lleva al formulario. Metadatos `description`, `og:*` y `theme-color`.
- Verificado en el navegador con un backend aislado: workspace nuevo, solo invitación, login real → app, sesión caducada → formulario, vuelta a la landing, 375 px sin scroll horizontal, modo oscuro; la landing solo llama a `/api/auth/me` y `/api/auth/providers`.
- 172 tests de backend, 26 de frontend. Change archivado `2026-12-08-add-public-landing`; nueva spec `public-landing`.

### 1.8.0 — 2026-12-07
- **Catálogo de proveedores de IA:** Claude, OpenAI (ChatGPT), Google Gemini, GitHub Models, Azure OpenAI, OpenRouter, Groq, Mistral, DeepSeek, xAI Grok, Ollama, LM Studio y servidores compatibles con OpenAI; clave cifrada por proveedor en Settings; formato de respuesta según capacidad (JSON Schema, modo JSON con esquema en instrucciones) con reintento en modo JSON si un modelo rechaza JSON Schema; error claro si el modelo no admite herramientas.
- **Selector en Settings → AI provider:** rejilla con buscador e insignias (Local, Open models, Many models), campos del proveedor elegido, "Load models" (`GET /api/settings/ai/models`: `/models`, lista de Anthropic, etiquetas de Ollama, catálogo de GitHub) con buscador, capacidades y enlaces a la clave; buscar "Copilot" explica GitHub Models.
- Verificado de verdad con Ollama desde la interfaz (cargar 5 modelos, elegir `qwen3:14b`, Test connection "OK"); el resto con tests de `fetch` simulado (Gemini, OpenRouter con reintento de formato, Groq en modo JSON, DeepSeek sin herramientas, Azure con despliegue y `api-key`, catálogo de GitHub).
- 172 tests de backend, 19 de frontend. Change archivado `2026-12-07-add-ai-provider-catalog`.

### 1.7.0 — 2026-12-07
- **Notificaciones** (fase 4): canales Slack (bloques), Microsoft Teams (tarjeta adaptativa) y email, con webhooks cifrados, lista blanca de hosts HTTPS y botón de prueba; reglas por evento (ejecución fallida, regresión, nuevo test inestable, caída de pass rate al cruzar el umbral, recuperado) y filtros (proyecto, entorno, rama con `*`, origen); mensajes con rama, commit, tests afectados y enlaces al reporte y al pipeline; análisis de IA opcional como segundo mensaje; deduplicación 6 h, reintentos y histórico de envíos. Settings → Notifications (ADMIN). Migración 6.
- **JUnit:** totales calculados desde los casos de test (corrige ejecuciones guardadas `PASSED` con tests fallidos cuando el reporte no trae el atributo `failures`).
- E2E real: 167 comprobaciones OK, incluida la sección `notifications` con un receptor HTTPS local (cada evento, deduplicación, reintento ante 500, fallo ante 404, email y seguimiento de IA con Ollama); la URL de los webhooks no aparece en respuestas ni en logs. UI verificada con los datos del E2E.
- 167 tests de backend, 19 de frontend. Change archivado `2026-12-07-add-notifications`; nueva spec `notifications`. Queda propuesto (sin implementar) `add-ai-provider-catalog`.

### 1.6.0 — 2026-12-07
- **Compare** (fase 3): calidad por entorno o por rama (ejecuciones, pass rate, duración media, último estado y pass rate diario), con "sin entorno"/"sin rama" para comparar ejecuciones locales contra CI; comparación A → B con indicadores enfrentados y veredicto por test (Regresión, Falla en ambos, Inestable, Más lento, Solo en B, Mejora, Solo en A, Sin cambios), contadores filtrables y orden por gravedad. `GET /api/analytics/comparison`.
- **Histórico por test:** panel lateral desde el detalle del reporte, el Dashboard y Compare: pass rate, flip rate, racha, duración media y p95, tira de resultados, desglose por entorno y rama, fallos agrupados y cada ejecución enlazada. Une las ejecuciones locales y de CI de un mismo test del catálogo. `GET /api/analytics/test-history`; la IA usa la misma función.
- **Enlace directo a una ejecución:** el detalle pide al backend la ejecución que no está cargada; "Run not found" solo si no existe.
- **Login arreglado en la máquina de desarrollo:** Vite escucha en `127.0.0.1` (los enlaces de los correos apuntaban a una dirección sin servidor), nueva página de buzón de desarrollo `#/auth/mailbox` enlazada desde el login; Google OAuth configurado desde Settings y probado de verdad (cuenta vinculada, rol ADMIN).
- E2E real: 145 comprobaciones OK (sección nueva `compare`: veredictos entre entornos y ramas, histórico con local + CI, 400 con A = B, 404 de ejecución inexistente); el E2E ignora reportes Cucumber vacíos. UI verificada: Compare, comparación qa → staging, histórico desde Compare y Dashboard, enlace directo a una ejecución publicada tras cargar la página.
- 155 tests de backend, 19 de frontend. Change archivado `2026-12-07-add-environment-comparison`; nuevas specs `environment-comparison` y `test-history`.

### 1.5.0 — 2026-12-06
- **Cuentas de equipo y API protegida:** toda la API exige sesión (salvo auth, ingesta con token y el script). Usuarios, identidades, sesiones y tokens de un solo uso persistentes (migración 5). Login con email + contraseña (activación por correo), Google y GitHub (flujo iniciado en el backend con `state` verificado, solo emails verificados, vínculo por email). Roles `ADMIN`/`MEMBER` (nunca sin admin), invitaciones por correo, restablecer contraseña, perfil propio y cierre de otras sesiones. CORS restringido y rechazo de orígenes ajenos.
- **Pantalla de inicio de sesión** a pantalla completa (registro, olvido de contraseña, páginas de activación, invitación y restablecimiento); vuelve sola al login si la sesión caduca.
- **Settings funcional:** Profile & security, Team (miembros, roles, activar/desactivar, invitaciones), AI provider (Claude/OpenAI/Ollama, modelo, claves; "Test connection" real), Email (Resend, "Send test email" real) y Sign-in & access (credenciales de Google/GitHub con URL de callback para copiar, dominios permitidos, registro abierto, duración de sesión). Secretos cifrados y de solo escritura (se ve la pista `…abcd`); los valores del entorno se muestran bloqueados.
- **Ingesta:** Cucumber JSON y reporter JSON de Playwright (reconocidos por contenido; JSON desconocidos ignorados con aviso en el log); botón **"Re-run in CI"** en el detalle de ejecuciones publicadas.
- E2E real: 130 comprobaciones OK (sección nueva `accounts` con 29, Playwright JSON real, Cucumber JSON real de Serenity y Karate); UI verificada: registro del primer admin, activación por enlace, IA configurada desde Settings con Ollama (respondió en 37 s), invitación aceptada como member, vista de member sin opciones de admin, "Re-run in CI".
- 149 tests de backend, 19 de frontend. Change archivado `2026-12-06-add-team-accounts`; nuevas specs `team-accounts` y `workspace-settings`.

### 1.4.0 — 2026-12-06
- **Ingesta CI/CD** (fase 2): los pipelines publican sus resultados en Qualnexa y aparecen como ejecuciones con origen CI (proveedor, rama, commit, build, enlace al pipeline) en History, Reports, Dashboard y AI Insights.
  - Tokens por proyecto creados y revocados desde la nueva sección **Integrations** (mostrados una vez, guardados como hash), con snippets para GitHub Actions, GitLab CI, Jenkins y curl, y publicaciones recientes.
  - `POST /api/ingest/v1/executions`: JUnit XML y Allure (nuevo parser, reintentos → flaky), zip como artifact, enlace con el catálogo, mismas reglas de estado (0 tests → `ERROR`), idempotencia por `externalId`, triage IA automático opcional.
  - Proyectos "CI only" (sin código local; el plan queda `BLOCKED` con check `ci-only`).
  - History filtra por rama, entorno y trigger; migración 4 (`ingest_tokens`, columnas `branch`, `commit_sha`, `environment`, `external_id`).
  - Script `ci/qualnexa-publish.sh` (compatible con bash 3.2) y ejemplos en `ci/examples/`.
- E2E real (`e2e/full_e2e.py` sección `ingest`, 21 comprobaciones OK): JUnit real de Playwright y Karate y un Allure, simulando GitHub/GitLab/Jenkins; idempotencia, token revocado, proyecto solo-CI, filtros y dashboard; triage automático con Ollama (veredicto test bug).
- 122 tests de backend, 19 de frontend. Change archivado `2026-12-06-add-ci-ingestion`; nueva spec `ci-ingestion`.

### 1.3.0 — 2026-12-06
- **AI Insights** (fase 1 de la evolución a plataforma de observabilidad de calidad): nueva sección con 4 agentes sobre datos reales almacenados:
  - **Failure triage** por ejecución `FAILED`/`ERROR`/`TIMEOUT`: veredicto (bug de producto, test, entorno, datos, flaky, infraestructura), confianza, causa raíz, evidencias, corrección sugerida y responsable, a partir del mensaje, stacktrace, código del test, su histórico y el final del log.
  - **Unstable tests**: causa probable y estabilización de los tests que pasan y fallan en el periodo.
  - **Quality briefing**: resumen ejecutivo, riesgos y recomendaciones; nota de salud calculada en código.
  - **Ask Qualnexa**: asistente con 9 herramientas de solo lectura y rastro visible de herramientas.
- Proveedor configurable: Claude con el SDK oficial (`claude-opus-5-5`, salidas estructuradas, fallback del servidor ante rechazos), y OpenAI u Ollama con una implementación OpenAI-compatible. Bucle de agente propio, el mismo para los tres.
- Trabajo asíncrono y persistido (migración 3: `ai_analyses`, `ai_conversations`), recuperado al reiniciar. Secretos redactados antes de enviar texto al proveedor. Acceso "Analyze with AI" desde el detalle del reporte.
- Verificado de verdad con Ollama (`qwen3:14b`): triage de Pytest y Playwright (test bug) y de Karate `ERROR` (infraestructura: clases de JDK 21 sobre JDK 17), asistente (3 herramientas, respuesta en español), briefing (salud 86). Sin credenciales de Anthropic en la máquina: Claude queda probado con tests unitarios.
- 113 tests de backend, 19 de frontend. Change archivado `2026-12-06-add-ai-insights`; nueva spec `ai-insights`.

### 1.2.0 — 2026-12-06
- "Prepare data" → **Edit data**: editar celdas, añadir y borrar filas de Examples y guardarlas en su origen: tabla en línea del `.feature` (reescrita alineada), CSV (mismo delimitador/comillas/BOM) o Excel `.xlsx` (primera hoja; conserva cabecera, estilos y otras hojas). Cabecera fija (la usan los `<parámetros>`).
- `PUT /api/projects/:id/tests/examples` con control de versión (hash del archivo → 409 si cambió fuera), validación (422) y escritura atómica; al editar un `.feature` se reinspecciona el proyecto.
- Nueva dependencia backend `exceljs` (MIT); `npm audit` reporta avisos moderados en sus dependencias transitivas (archiver, uuid, glob) — uso limitado a leer/escribir libros locales. `fast-xml-parser` actualizado a 5.12.1 (cierra el aviso moderado previo; E2E de Pytest/Playwright y 99 tests en verde).
- 99 tests de backend; verificado sobre una copia de `Karate_v2_demo` (fila en línea y fila de CSV añadidas y ejecutadas, 409, 422, edición desde la UI). Change archivado `2026-12-06-add-examples-data-editor`.

### 1.1.0 — 2026-12-06
- Explorador de tests: cada test del árbol se despliega para ver su código (Gherkin resaltado con tags, Background y Examples; bloque `test(...)` de Playwright; función de Pytest). Endpoint `GET /api/projects/:id/tests/source?testId=`. Vocabulario por framework (Feature/Scenario, Spec/Test) en el árbol y en la página del proyecto.
- "Prepare data": elegir filas de Examples y ejecutarlas (`exampleLines` en la selección `TESTS`); Karate agrupa líneas del mismo feature (`feature:16:17`); los resultados se enlazan al scenario. Examples de CSV: vista previa, se ejecutan juntos.
- Serenity: reporte por ejecución (`-Dserenity.outputDirectory`) — antes el reporte agregaba ejecuciones anteriores (1 scenario ejecutado, 2 en el reporte).
- ZIP de reporte nombrado `<proyecto>_<ddmmyy>_<hhmm>.zip`.
- Reports rediseñado sobre `GET /api/analytics/reports`: filtros (periodo, proyecto, estados, búsqueda), KPIs de tests, tests por día, pass rate por framework, fallos agrupados por causa, tests más lentos, tabla ordenable con descarga del ZIP.
- 95 tests de backend, 17 de frontend; E2E `e2e/full_e2e.py` 71/71 en backend limpio. Change archivado `2026-12-06-add-test-explorer-and-reports`; nueva spec `test-explorer`.

### 1.0.2 — 2026-12-06
- E2E completo versionado en `e2e/full_e2e.py` (ver `e2e/README.md`): 64 comprobaciones sobre Karate, Serenity, Playwright, Pytest, configuraciones (JDK fijado, Custom Command, variables, timeout, ejecutable inexistente), cancelación, logs, histórico, dashboard y persistencia. Resultado en backend limpio: 64/64 OK.
- Karate: cada selección corre en un único runner que la cubre (antes "todo" lanzaba todos los runners y repetía scenarios: 40 resultados para 28); ejemplos de Scenario Outline enlazados a su scenario.
- Frontend: la lista de ejecuciones se refresca al terminar/cerrar, mientras hay activas y con Executions abierta (antes quedaban "Running" y no se veían las lanzadas fuera).
- Tests UI de Karate contra la demo pública de OrangeHRM: pasan solos y pueden fallar en la suite completa por el sitio externo; Qualnexa lo reporta como `FAILED` con resultados.
- Change archivado `2026-12-06-fix-e2e-findings`.

### 1.0.1 — 2026-12-06
- Bug: una ejecución de Karate de un scenario con `@ignore` terminaba `PASSED` con 0 tests. Ahora un reporte con 0 tests termina en `ERROR` explicando cuántos se planificaron y por qué pueden no haberse ejecutado.
- El plan avisa de los tests que el framework nunca ejecuta (`skippedLabels`; Karate `@ignore`): `BLOCKED` si es toda la selección, `WARNING` si es parte. Proyectos Karate registrados antes deben re-inspeccionarse (el proyecto `karate` del entorno de desarrollo ya lo está).
- 78 tests de backend; E2E real con `Karate_v2_demo`. Change archivado `2026-12-06-fix-empty-test-runs`.

### 1.0.0 — 2026-12-06
- Dashboard "Quality Overview" rediseñado con datos reales: veredicto de salud, selector 7/14/30 días, franja "Live now" de ejecuciones activas con tiempo transcurrido, 5 KPIs con variación frente al periodo anterior y sparkline (pass rate de ejecuciones, ejecuciones, pass rate de tests, errores técnicos, duración media).
- Gráfico diario de resultados (columnas apiladas con tooltip, leyenda y tabla accesible), donut de distribución, categorías de fallo, salud por proyecto (pass rate, últimas ejecuciones, última ejecución, duración), tests con más fallos e inestables, actividad reciente y cobertura del catálogo (tests del catálogo ejecutados en el periodo).
- Navegación desde el Dashboard a proyecto, reporte (con "Back to Dashboard") y ejecución en vivo; refresco cada 5 s con ejecuciones activas y cada 30 s sin ellas.
- Backend: `GET /api/analytics/dashboard` (zod), `core/analytics/dashboard-analytics.ts` puro con tests, lecturas nuevas en `execution-store.ts`.
- 75 tests de backend, 13 de frontend; verificado en el navegador (claro y oscuro) con ejecuciones reales de las demos, Karate y Serenity.
- Change archivado `2026-12-06-add-quality-dashboard`; nueva spec `quality-analytics`.

### 0.9.0 — 2026-12-06
- Resultados por test especificados (suite, nombre, estado, duración, fallo con mensaje/stacktrace/categoría); la limitación "solo conteos" estaba desactualizada.
- Mensajes y stacktraces del JUnit XML con entidades decodificadas (`&#10;` → salto de línea).
- Cada resultado se enlaza con su test del catálogo (`catalogTestId`) y hereda sus etiquetas: linkers de Pytest (parametrizados → función), Playwright (spec + título, describes), Karate (`[n:línea]`) y Cucumber/Serenity (feature + scenario, outlines).
- 69 tests de backend; E2E con demos (Pytest 7/7 y Playwright 5/5 enlazados) y proyectos reales (Karate `create-booking.feature:9`, Serenity `loginOpenCart.feature:11`).
- Change archivado `2026-12-06-link-test-results-to-catalog`; spec execution-lifecycle (16 req).

### 0.8.0 — 2026-12-06
- Catálogo de Playwright corregido: `test.describe`, `test.step`, hooks y tests comentados ya no cuentan; etiquetas de `{ tag }` y de los describes detectadas; `@playwright` del import ya no es etiqueta; el spec no reparte etiquetas a todos sus tests (los tests planificados por etiqueta coinciden con los ejecutados).
- Tests de Playwright identificados por `ruta:línea`; la selección de un test ejecuta `playwright test ruta:línea` (catálogos antiguos sin línea siguen con `--grep` por título hasta re-inspeccionar).
- Etiquetas de Playwright con `@` (`@smoke`), como Cucumber, Karate y Pytest.
- 57 tests de backend; E2E de demos (26 checks) en verde.
- Change archivado `2026-12-06-fix-playwright-catalog`; specs: project-registry (9 req), framework-execution.

### 0.7.0 — 2026-12-06
- Ejecución real de Playwright y Pytest (roadmap paso 6): receta Pytest (`python -m pytest`, node ids, `-m` para markers) y catálogo Pytest con tests en clases `Test*` y markers de test/clase/módulo como `@etiqueta`.
- Directorio de reportes por ejecución (`<dataDir>/reports/<jobId>`); Playwright y Pytest escriben ahí su JUnit XML; el parser lo incluye y ahora acepta raíz `<testsuites>` además de `<testsuite>`.
- `QUALNEXA_ENVIRONMENT` para Playwright/Pytest; `--project` en Playwright solo si el entorno es un project de su config.
- Proyectos demo versionados en `examples/` (playwright-demo, pytest-demo; dependencias instaladas localmente, no versionadas).
- 53 tests de backend, 10 de frontend; E2E de demos (19 checks) en verde.
- Change archivado `2026-12-06-add-pytest-playwright-execution`; specs actualizadas: framework-execution (4 req), execution-lifecycle, project-registry (7 req).

### 0.6.0 — 2026-12-06
- `GET /api/executions`: histórico paginado (cursor keyset estable) y filtrable por proyecto y estados; sin logs.
- Cada ejecución registra su selección (todos/tag/feature/scenario) y los tests planificados.
- Sección History con filtros, "Load more", columna "qué se ejecutó" y totales; panel de ejecuciones del proyecto con selección por fila y filtro de estado canónico (arregla el filtro "COMPLETED" roto por la fusión).
- `JobStatusPill` y `lib/execution-format.ts` compartidos. 43 tests de backend, 10 de frontend; E2E del listado (21) y regresión completa.
- Change archivado `2026-12-06-add-execution-history`; nueva spec `execution-history`.

### 0.5.1 — 2026-12-06
- Fusionada la rama del usuario `origin/feature/execution-lifecycle-runs-fix` (commit `2975270`, no estaba en `main`): las 7 secciones del menú, adapters Node/Playwright, `/api/settings/*`, detalle por test, categorías de fallo y reporte nativo.
- `status` sigue siendo el canónico; `lifecycleStatus` y `testResultStatus` se derivan de él (`core/execution/execution-status.ts`). Resultados antiguos se completan con `tests`/`failures` vacíos al leerlos.
- El trabajo en curso de `add-execution-history` se guardó en `git stash` durante la fusión y se replanteó sobre las secciones existentes (ver 0.6.0).

### 0.5.0 — 2026-12-06
- Validado el E2E con dos proyectos reales (Karate y Serenity) ejecutando por tag, feature y scenario.
- Serenity/Cucumber: selección por feature/scenario (`-Dcucumber.features`), tags + feature combinables, entorno con `-Denvironment`.
- Check `test-selection` en el plan: `BLOCKED` si la selección no se puede aplicar, `WARNING` con Custom Command.
- Resultados JUnit también en el directorio de build de Maven (`BuildToolDescriptor.outputDirectory`) y solo de la ejecución actual (foto previa de reportes).
- El catálogo ignora archivos ocultos y metadatos de macOS (`._*`).
- 40 tests del backend. Change archivado `2026-12-06-fix-maven-cucumber-execution`; nueva spec `framework-execution`.

### 0.4.1 — 2026-12-05
- Custom Command: los argumentos se interpretan con comillas y escapes estilo POSIX (`frontend/src/lib/command-line.ts`), se muestran entrecomillados al recargar (ida y vuelta exacta), una comilla sin cerrar bloquea "Prepare execution", y guardar desde el diálogo conserva las variables de entorno.
- "Prepare execution" espera a que se guarden las preferencias antes de crear el plan (antes podía usar las anteriores, incluida la JDK fijada).
- Primeros tests del frontend (`npm --prefix frontend test`, `node --test`, 8 tests). Verificado en el navegador.
- Change archivado `2026-12-05-fix-custom-command-editing`; `project-registry` con 5 requisitos.

### 0.4.0 — 2026-12-05
- Logs estructurados: entradas con secuencia, hora y stream (`stdout`, `stderr`, `system`) en `execution_logs` (migración de esquema v2 que convierte los logs existentes).
- Mensajes del runner en el log (cola, comando, directorio, Java, inicio, cancelación, timeout, código de salida, resultados, artifacts, estado final).
- `GET /api/executions/jobs/:id/logs?after=&limit=`; **BREAKING**: `GET /api/executions/jobs/:id` sin `stdout`/`stderr`.
- UI de logs incremental con hora por línea y colores por stream; executor sin copia en memoria de la salida y con decodificación UTF-8 por stream.
- 24 tests del backend; E2E de logs (27), estados (8), JDK (7) y persistencia (15). `.claude/launch.json` para levantar backend y frontend en el navegador integrado (para pruebas aisladas, arrancar el backend con un `QUALNEXA_DATA_DIR` temporal).
- Change archivado `2026-12-05-structured-execution-logs`; `execution-lifecycle` con 14 requisitos.

### 0.3.0 — 2026-12-05
- Persistencia de proyectos, preferencias de ejecución y ejecuciones en `<QUALNEXA_DATA_DIR>/qualnexa.db` (`node:sqlite`, migraciones por `PRAGMA user_version`); artifacts bajo el mismo directorio.
- Identidad estable del proyecto por ubicación; recuperación de ejecuciones interrumpidas al arrancar; logs a disco con throttling de 2 s.
- Primeros tests del backend (`npm --prefix backend test`, 14 tests). E2E de reinicio y de caída verificados.
- Specs: nueva `project-registry`; `execution-lifecycle` +2 requisitos. Change archivado `2026-12-05-persist-projects-and-executions`.

### 0.2.0 — 2026-12-05
- OpenSpec inicializado (skills de Claude en `.claude/skills`), specs base: `execution-lifecycle`, `java-runtime-selection`.
- Selección automática de JDK por proyecto; discovery con rutas estables de Homebrew y JDK por defecto real.
- `CONTEXTO.md` y rutina de arranque diario en `CLAUDE.md`.

### 0.1.1 — 2026-12-05
- Estados `ERROR` y `TIMEOUT`, campo `trigger` (`MANUAL` desde la UI), clasificación en `execution-outcome.ts`, logs conservados si el proceso falla. Badges nuevos en la UI.
- `CLAUDE.md` añadido al repo.

### 0.1.0 — base clonada
- Repo `aematosy/Qualnexa` en `9840950` (discovery multi-framework, ejecución Maven/Gradle/Custom Command, auth local/OAuth).
