# Qualnexa Agent

A window ([Tauri 2](https://tauri.app)) around the engine. Today it starts the engine, lets its user choose a folder with the window of the system, and shows the framework and the tests that the engine finds. It does not connect to Qualnexa nor run tests yet.

It needs Rust and, on Linux, `libwebkit2gtk-4.1-dev librsvg2-dev libxdo-dev`.

```bash
npm ci --prefix backend
node agent/scripts/build-engine.mjs --all
cd agent/app
npm ci
npm run dev
```

`npm run build -- --bundles app` leaves the Mac app in `src-tauri/target/release/bundle/macos`; on the others, `npm run build -- --no-bundle` leaves the program in `src-tauri/target/release`. They are not signed and there are no installers.

- `src-tauri/src/engine.rs` starts and ends the engine, `roots.rs` keeps the authorised folder, `agent.rs` has the state of the window, and `lib.rs` joins them to Tauri. No test is found nor run in Rust.
- The engine is the package of `agent/dist`, checked file by file by `scripts/prepare-engine.mjs`. The messages are in [`IPC.md`](../IPC.md).
- `ui/` only draws the state. It can ask for three things (`get_state`, `select_folder`, `retry_engine`) and cannot give a path.
- The authorised folder is kept in `folders.json`, in the settings of the app of each system; the log of the engine in `engine.log`, in its logs.

## Tests

```bash
npm run prepare-engine
npm test
cargo test --manifest-path src-tauri/Cargo.toml
node test/app_e2e.mjs <program that was built>
```

The last one opens the app, checks that its page loads, and that no process stays when it is closed or killed. By hand, because no test can use the window of the system: Select Folder, Cancel, choose a project, end the process of the engine, Retry, close.
