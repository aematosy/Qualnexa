# Qualnexa Agent

A window ([Tauri 2](https://tauri.app)) around the engine. It connects its computer to a published Qualnexa ([`CLOUD.md`](../CLOUD.md)), and the engine runs there the tests that Qualnexa asks for. Once it is allowed, its window closes and it goes on in the background: the folders are chosen and the tests are run from the web. Its icon in the menu bar (macOS) or the tray (Windows), or opening it again, shows the window; Quit ends it.

It needs Rust and, on Linux, `libwebkit2gtk-4.1-dev librsvg2-dev libxdo-dev`.

```bash
npm ci --prefix backend
node agent/scripts/build-engine.mjs --all
cd agent/app
npm ci
npm run dev
```

`npm run build -- --bundles app` leaves the Mac app in `src-tauri/target/release/bundle/macos`; on the others, `npm run build -- --no-bundle` leaves the program in `src-tauri/target/release`. They are not signed and there are no installers.

- `src-tauri/src/engine.rs` starts and ends the engine, `agent.rs` has its state and what it works for, `folder.rs` checks a chosen folder, `panel.rs` opens the window to choose it on macOS, `terminal.rs` finds the PATH of the person, `connection.rs` the connection with Qualnexa (`device.rs`, `vault.rs`, `cloud.rs`), and `lib.rs` joins them to Tauri. No test is found nor run in Rust.
- The engine is the package of `agent/dist`, checked file by file by `scripts/prepare-engine.mjs`. The messages are in [`IPC.md`](../IPC.md).
- `ui/` only draws the state. It can ask for six things (`get_state`, `retry_engine`, `connect`, `cancel_connect`, `open_qualnexa`, `quit`), cannot give a path nor an address, and never sees the credential.
- The folders that were chosen are kept in `engine/config.json`, in the settings of the app of each system; the identity of the computer in `device.json`, next to it; the log of the engine in `engine.log`, in its logs. The credential is in the safe place of the system.

For development, `QUALNEXA_URL` connects it to another Qualnexa (`https`, or this computer), and `QUALNEXA_AGENT_VAULT=memory` does not keep the credential. On macOS, an app that was built again is another one for the Keychain, and it may ask for permission.

## Tests

```bash
npm run prepare-engine
npm test
cargo test --manifest-path src-tauri/Cargo.toml
node test/app_e2e.mjs <program that was built>
```

The last one opens the app, checks that its page loads, and that no process stays when it is closed or killed. Against a disposable Qualnexa, with PostgreSQL (`PGBIN`):

```bash
cargo build --example link --manifest-path src-tauri/Cargo.toml
node ../../e2e/agent_pairing_e2e.mjs
node ../../e2e/agent_dispatch_e2e.mjs src-tauri/engine   # runs real projects from the web
node ../../e2e/agent_window_e2e.mjs <program>   # Linux: it presses the buttons of the window
```

By hand, because no test can use the window of the system: Allow, choose a folder from the web, cancel, choose a project, run it, close the window, open it, Quit.
