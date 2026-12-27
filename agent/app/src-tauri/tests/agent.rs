//! The Agent without its window, with the packaged engine (`npm run prepare-engine`)
//! and with programs that answer as a broken or a different engine would.
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, channel};
use std::time::{Duration, Instant};

use qualnexa_agent::agent::{Agent, EngineState, State, Work};
use qualnexa_agent::device::Credential;
use qualnexa_agent::ipc::PROTOCOL;
use tempfile::TempDir;

const HERE: &str = env!("CARGO_MANIFEST_DIR");

fn packaged() -> PathBuf {
    let folder = Path::new(HERE).join("engine");
    assert!(folder.join("version.json").exists(), "first: npm run prepare-engine");
    folder
}

struct Test {
    agent: Arc<Agent>,
    /// The requests to open the window to choose a folder.
    asked: Receiver<String>,
    home: TempDir,
}

impl Test {
    fn new(engine: &Path) -> Self {
        let home = tempfile::tempdir().unwrap();
        let (sender, asked) = channel();
        let agent = Agent::new(engine.into(), home.path(), home.path().join("engine.log"), |_| (), move |id| {
            let _ = sender.send(id);
        }, || ());
        Self { agent, asked, home }
    }

    fn failure(&self) -> String {
        match self.agent.state().engine {
            EngineState::Failed { message } => message,
            other => panic!("it did not fail: {other:?}"),
        }
    }

    fn is_ready(&self) -> bool {
        matches!(self.agent.state().engine, EngineState::Ready { .. })
    }
}

/// A folder as the one of the engine, that runs `script` instead.
fn stand_in(script: &str) -> TempDir {
    let folder = tempfile::tempdir().unwrap();
    let node = if cfg!(windows) { "node.exe" } else { "node" };
    fs::create_dir_all(folder.path().join("runtime")).unwrap();
    fs::create_dir_all(folder.path().join("engine")).unwrap();
    let (from, to) = (packaged().join("runtime").join(node), folder.path().join("runtime").join(node));
    fs::hard_link(&from, &to).or_else(|_| fs::copy(&from, &to).map(|_| ())).unwrap();
    fs::write(folder.path().join("engine/engine.mjs"), script).unwrap();
    folder
}

/// Answers with `version` of the protocol, and does `on_work` when it is sent to work.
fn speaking(version: u32, on_work: &str) -> TempDir {
    stand_in(&format!(
        r#"import {{ createInterface }} from "node:readline";
const say = (type, replyTo, payload) => process.stdout.write(JSON.stringify({{ protocolVersion: {version}, messageId: "x", type, timestamp: new Date().toISOString(), replyTo, payload }}) + "\n");
for await (const line of createInterface({{ input: process.stdin }})) {{
  const {{ type, messageId, payload }} = JSON.parse(line);
  if (type === "hello") say("ready", messageId, {{ engineVersion: "7" }});
  if (type === "version") say("version", messageId, {{ engineVersion: "7", nodeVersion: "1", os: "x", arch: "y" }});
  if (type === "work.start") {{ {on_work} }}
  if (type === "shutdown") process.exit();
}}"#
    ))
}

fn wait(what: &str, done: impl Fn() -> bool) {
    let end = Instant::now() + Duration::from_secs(15);
    while !done() {
        assert!(Instant::now() < end, "{what}");
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn is_alive(id: u32) -> bool {
    let output = if cfg!(windows) {
        Command::new("tasklist").args(["/FI", &format!("PID eq {id}"), "/NH", "/FO", "CSV"]).output()
    } else {
        Command::new("ps").args(["-o", "pid=", "-p", &id.to_string()]).output()
    };
    String::from_utf8_lossy(&output.unwrap().stdout).contains(&id.to_string())
}

fn end_process(id: u32) {
    let status = if cfg!(windows) {
        Command::new("taskkill").args(["/F", "/PID", &id.to_string()]).status()
    } else {
        Command::new("kill").args(["-9", &id.to_string()]).status()
    };
    assert!(status.unwrap().success());
}

const SERVER: &str = "http://127.0.0.1:9";

#[test]
fn the_engine_starts_says_its_version_works_and_ends() {
    let test = Test::new(&packaged());
    assert_eq!(test.agent.state(), State { engine: EngineState::Starting, work: Work::default() });
    // Allowed before there is an engine: it works as soon as there is one.
    let credential = Credential::new().unwrap();
    test.agent.allow(SERVER, Some(&credential));
    test.agent.start();
    let EngineState::Ready { version } = test.agent.state().engine else { panic!("{:?}", test.agent.state()) };
    let about: serde_json::Value = serde_json::from_slice(&fs::read(packaged().join("version.json")).unwrap()).unwrap();
    assert_eq!(version.engine_version, about["version"]);
    let id = test.agent.engine_id().unwrap();
    assert!(is_alive(id));

    let log = || fs::read_to_string(test.home.path().join("engine.log")).unwrap_or_default();
    wait("it does not work", || log().contains("cannot be reached"));
    assert!(test.home.path().join("engine/data").is_dir(), "its files are apart");
    test.agent.end();
    assert!(!is_alive(id));
    test.agent.start();
    assert_eq!(test.agent.engine_id(), None, "nothing starts after the end");
    assert!(!log().contains(credential.reveal()) && !log().contains("protocolVersion"), "{}", log());
}

#[test]
fn the_engine_receives_the_permission_and_loses_it() {
    let engine = speaking(PROTOCOL, r#"say("work.state", undefined, { status: "WORKING", projects: [payload.server, payload.token], running: null });"#);
    fs::write(engine.path().join("engine/engine.mjs"), fs::read_to_string(engine.path().join("engine/engine.mjs")).unwrap().replace(r#"if (type === "shutdown")"#, r#"if (type === "work.stop") say("work.state", undefined, { status: "STOPPED", projects: [], message: "bye" }); if (type === "shutdown")"#)).unwrap();
    let test = Test::new(engine.path());
    test.agent.start();
    let credential = Credential::new().unwrap();
    test.agent.allow(SERVER, Some(&credential));
    wait("it did not receive it", || test.agent.state().work.projects == [SERVER, credential.reveal()]);
    test.agent.allow(SERVER, None);
    wait("it did not lose it", || test.agent.state().work.message.as_deref() == Some("bye"));
    test.agent.end();
}

#[test]
fn a_folder_is_chosen_for_who_asked_for_it() {
    let engine = speaking(PROTOCOL, r#"say("folder.needed", undefined, { id: "q-1" });"#);
    let script = engine.path().join("engine/engine.mjs");
    let told = r#"if (type === "folder.chosen") say("work.state", undefined, { status: "WORKING", projects: [JSON.stringify(payload)] }); if (type === "shutdown")"#;
    fs::write(&script, fs::read_to_string(&script).unwrap().replace(r#"if (type === "shutdown")"#, told)).unwrap();
    let test = Test::new(engine.path());
    test.agent.start();
    test.agent.allow(SERVER, Some(&Credential::new().unwrap()));
    let id = test.asked.recv_timeout(Duration::from_secs(10)).unwrap();
    assert_eq!(id, "q-1");
    let answer = || test.agent.state().work.projects.first().and_then(|text| serde_json::from_str::<serde_json::Value>(text).ok()).unwrap_or_default();
    let folder = dunce::canonicalize(test.home.path()).unwrap();
    test.agent.chosen(&id, Some(folder.clone()));
    wait("the folder did not arrive", || answer()["path"] == folder.to_str().unwrap());
    test.agent.chosen(&id, None);
    wait("the closed window did not arrive", || answer().get("path").is_none() && answer().get("problem").is_none());
    test.agent.chosen(&id, Some(folder.join("nowhere")));
    wait("the problem did not arrive", || answer()["problem"].as_str().is_some_and(|text| text.contains("does not exist")));
    test.agent.end();
}

#[test]
fn an_engine_of_another_protocol_is_refused() {
    let engine = speaking(PROTOCOL + 1, "");
    let test = Test::new(engine.path());
    test.agent.start();
    assert!(test.failure().contains(&format!("version {}", PROTOCOL + 1)), "{}", test.failure());
    assert_eq!(test.agent.engine_id(), None);
}

#[test]
fn an_engine_that_cannot_start_or_be_understood_says_so() {
    let nowhere = tempfile::tempdir().unwrap();
    let missing = Test::new(nowhere.path());
    missing.agent.start();
    assert!(missing.failure().contains("could not be started"));

    for (script, expected) in [("console.log('Hello');", "does not understand"), ("process.exit(3);", "stopped")] {
        let engine = stand_in(script);
        let test = Test::new(engine.path());
        test.agent.start();
        assert!(test.failure().contains(expected), "{}", test.failure());
    }
}

#[test]
fn an_engine_that_dies_is_noticed_and_retry_starts_another() {
    let test = Test::new(&packaged());
    test.agent.start();
    let first = test.agent.engine_id().unwrap();
    end_process(first);
    wait("the window was not told", || !test.is_ready());
    assert!(test.failure().contains("stopped"));

    test.agent.start();
    assert!(test.is_ready());
    let second = test.agent.engine_id().unwrap();
    assert_ne!(first, second);
    // Asked twice, there is still one.
    test.agent.start();
    assert_eq!(test.agent.engine_id(), Some(second));
    test.agent.end();
    assert!(!is_alive(second));
}

#[test]
fn an_engine_that_dies_working_says_nothing_of_its_work() {
    let engine = speaking(PROTOCOL, r#"say("work.state", undefined, { status: "WORKING", projects: ["shop"], running: "shop" }); setTimeout(() => process.exit(1), 300);"#);
    let test = Test::new(engine.path());
    test.agent.allow(SERVER, Some(&Credential::new().unwrap()));
    test.agent.start();
    wait("it does not run", || test.agent.state().work.running.is_some());
    wait("it did not end", || !test.is_ready());
    assert_eq!(test.agent.state().work, Work::default());
}
