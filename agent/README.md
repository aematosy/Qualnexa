# Qualnexa engine

The runner of Qualnexa with the official Node.js inside, so a computer needs neither Node.js nor Git to use it. The Qualnexa Agent ([`app/`](app/README.md)) is a window around it.

```bash
npm ci --prefix backend
node agent/scripts/build-engine.mjs --all
```

The packages are left in `agent/dist/`, each one with a `.json` that says its system, versions, size and SHA-256. One computer builds the four: the engine is the same file and only Node.js changes.

```
qualnexa-engine/
  qualnexa-engine     what starts it (qualnexa-engine.cmd on Windows)
  runtime/            the official Node.js, only its program, and its licence
  engine/             the engine in one file, and its embedded database
  LICENSES.txt        of the libraries inside
  version.json        versions and SHA-256 of each file
```

- `qualnexa-engine start` works like `npm run runner -- start`, with the same settings (`~/.qualnexa-runner`, or `QUALNEXA_RUNNER_DIR`). Only one of the two works at once with the same settings.
- `qualnexa-engine ipc` answers the Agent, by its standard input and output ([`IPC.md`](IPC.md)). It reads one authorised folder and does not connect to anything.
- `qualnexa-engine version` says what it is.
- It keeps no state of its own: its embedded database is only in memory. The files of a run are deleted when Qualnexa confirms them. If it does not, they stay 7 days in `data/work/<executionId>/`, inside the folder of the settings.
- If the engine dies, its tests stop with it, and the run ends as `ERROR`. Nothing is resumed nor repeated. On Windows the system does it, with a Job Object; on macOS and Linux, a small guard that waits for the engine to end and stops the process group of the tests.
- `data/attempts/` has an empty file for each run that began, for 90 days: one that is sent twice runs once.
- It has no window to choose a folder: the Agent has its own.
- `engine.json` has the version of the engine and the one of Node.js, with the hash of each download. To update Node.js, change both from `https://nodejs.org/dist/v<version>/SHASUMS256.txt`.

**The Node.js inside is only for Qualnexa.** It is not in the PATH. A Playwright project uses its own Node.js, Pytest its Python, and Karate or Serenity their Java and Maven or Gradle: the ones of the computer, or the ones Qualnexa prepares.

To check a package against the runner of today, without Node.js in the PATH:

```bash
node agent/test/engine_e2e.mjs agent/dist/qualnexa-engine-0.2.0-darwin-arm64/qualnexa-engine
```

`SERENITY_PROJECT=<folder>` adds the login feature of that project, on a copy.
