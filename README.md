# Test Automation Execution Platform (Qualnexa)

> Estado actual, roadmap y arranque diario: [`CONTEXTO.md`](CONTEXTO.md) · Reglas del proyecto: [`CLAUDE.md`](CLAUDE.md) · Specs: [`openspec/specs/`](openspec/specs)

Centralized platform for discovering, validating and executing automation projects.

Initial scope:

- Serenity BDD
- Screenplay
- Maven
- GitHub
- Bitbucket
- Local project upload
- Feature discovery
- Scenario discovery
- Tag discovery
- Environment selection
- Project readiness
- Isolated execution
- Serenity reports

Architecture:

- Frontend: React + TypeScript + Vite (`frontend/`)
- Backend: Fastify + TypeScript (`backend/`)
- Persistence: PostgreSQL. The server of `DATABASE_URL` or, without it, one embedded in `QUALNEXA_DATA_DIR` (default `backend/.data/`) that comes with `npm install` on macOS, Linux and Windows. Only execution plans stay in memory
- Files: reports, evidence and the logs of finished runs in `QUALNEXA_DATA_DIR` or, with the `QUALNEXA_S3_*` variables, in Neon Object Storage, Cloudflare R2 or another S3-compatible service
- Email delivery: Resend in production, local mailbox fallback in development
- Execution: local process execution (no container isolation yet)
- Tools of the projects: what is installed is used; the Java, Maven, Gradle, Node.js, pnpm, Yarn or Python that is missing is downloaded from its official site to `~/.qualnexa/tools`, and Pytest projects get a virtual environment there. `QUALNEXA_AUTO_TOOLS=false` turns it off

## Setup

Install dependencies (do this on the machine/OS you will actually run on;
`node_modules` must not be copied between platforms, since some packages
ship native binaries):

```bash
npm install
npm --prefix backend install
npm --prefix frontend install
```

Configure the backend before starting it (optional for local development):

```bash
cp backend/.env.example backend/.env
# edit ALLOWED_PROJECT_ROOTS in backend/.env
```

`ALLOWED_PROJECT_ROOTS` is a comma-separated allowlist of absolute
directories the backend may browse (`/api/filesystem/*`) or inspect/execute
projects from (`/api/projects/inspect`). With no value configured, those
endpoints accept any path reachable from this machine — fine while
developing locally, but set this before exposing the backend beyond your
own machine. See `backend/src/config/allowed-roots.ts`.

For email verification:

- `RESEND_API_KEY` and `EMAIL_FROM` enable real delivery through Resend.
- If either value is missing, the backend falls back to the local dev mailbox.
- The dev mailbox endpoint is only available outside production.

To keep the data in a PostgreSQL server (Neon, for example), set `DATABASE_URL`
and `QUALNEXA_SECRET_KEY` in `backend/.env`; see `backend/.env.example`.

To keep reports, evidence and logs in Neon Object Storage or Cloudflare R2, set the `QUALNEXA_S3_*`
variables in the same file and restart the backend: the files it already has
are moved there. How long they are kept is set in Settings → Storage.

To publish Qualnexa on the internet for your team (results from CI, and tests
that run in GitHub Actions or on the computers you connect with `npm run runner`), follow `docs/PUBLICAR.md`. It uses `render.yaml` and
`QUALNEXA_HOSTED=true`.

Coming from Qualnexa 1.13 or earlier: stop the backend and run
`npm --prefix backend run import:sqlite` once to bring `qualnexa.db`.

Run both apps together from the repo root:

```bash
npm run dev
```
