# Qualnexa — Contexto de trabajo

> Documento vivo y versionado. Se lee al **empezar cada sesión** y se actualiza al **terminar cada cambio**.
> Reglas permanentes del proyecto: [`CLAUDE.md`](CLAUDE.md). Comportamiento acordado del sistema: [`openspec/specs/`](openspec/specs).

**Última actualización:** 2026-12-08 · **Rama de trabajo:** `feat/execution-status-error-timeout`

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
| Adapters | `backend/src/adapters/{runtimes,build-tools,frameworks,execution}` | Discovery: Serenity, Karate, Playwright, Pytest. Ejecución: Maven, Gradle, Custom Command. |
| Proceso | `backend/src/infrastructure/process/node-process-executor.ts` | `spawn` sin shell, grupo de procesos, timeout y kill de árbol. |
| Resultados | `backend/src/results/` | Solo JUnit XML (surefire/failsafe/Gradle). Artifacts → `backend/.data/artifacts/<jobId>`. |
| Entorno | `backend/src/environment/` | Doctor, discovery y selección de JDK. |
| Persistencia | `backend/src/infrastructure/persistence/database.ts` (`node:sqlite`) | Proyectos, preferencias y ejecuciones en `<QUALNEXA_DATA_DIR>/qualnexa.db` (por defecto `backend/.data/`). Planes, usuarios y sesiones siguen en memoria. |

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


## 6. Limitaciones conocidas

- Los planes de ejecución siguen en memoria (se pierden al reiniciar). Usuarios y sesiones ya son persistentes; el límite de intentos de login es en memoria (una instancia).
- Proyectos subidos como zip viven en el `tmpdir` del sistema; tras reiniciar el equipo sus ejecuciones terminan en `ERROR`.
- Si el backend muere, los procesos de tests lanzados pueden seguir vivos (no se guarda el `pid`).
- `parameters` del plan se aceptan pero no llegan al comando.
- El diálogo de configuración no permite editar las variables de entorno del Custom Command (se conservan las guardadas por API).
- El diálogo de logs muestra como máximo las últimas 5.000 líneas; el log completo está en `GET /api/executions/jobs/:id/logs`.
- Enlace de resultados con el catálogo (`catalogTestId`): solo cuando la correspondencia es única entre los tests planificados; dos tests de Playwright con el mismo título en un spec, o scenarios repetidos sin feature identificable en Cucumber, quedan sin enlazar. Las ejecuciones anteriores a 0.9.0 no tienen enlace.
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
- Proyecto Java sin versión declarada: sin check `java-runtime`, usa la JDK por defecto.
- `frontend/.axet-code/` (232 archivos de caché) está commiteado por error.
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
| 2026-12-06 | `status` canónico (PASSED/FAILED/ERROR/CANCELLED/TIMEOUT); `lifecycleStatus`/`testResultStatus` de la rama fusionada se derivan de él, nunca se fijan aparte. |
| 2026-12-06 | El histórico mejora las pantallas existentes del usuario (History, panel de ejecuciones del proyecto) en vez de crear otras. History usa `GET /api/executions` (paginado); Executions/Reports siguen con `GET /api/executions/jobs` (500 más recientes); el Dashboard usa `GET /api/analytics/dashboard` (desde 1.0.0). |
| 2026-12-06 | Selección Cucumber/Serenity con `cucumber.features`; si un framework no puede aplicar la selección, el plan queda `BLOCKED` (o `WARNING` con Custom Command) en vez de ejecutar todo. Entorno de Serenity con `-Denvironment`. |
| 2026-12-06 | Resultados: se busca también en el `<build><directory>` de Maven (interpolado al inspeccionar) y solo cuentan los reportes creados o reescritos por la ejecución (foto `mtimeMs:size` previa), no por ventana de tiempo. |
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

## 9. Bitácora (versionada)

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
