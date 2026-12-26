//! The Agent without its window, with the packaged engine (`npm run prepare-engine`)
//! and with programs that answer as a broken or a different engine would.
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, channel};
use std::time::{Duration, Instant};

use qualnexa_agent::agent::{Agent, Discovery, EngineState, State};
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
    states: Receiver<State>,
    home: TempDir,
}

impl Test {
    fn new(engine: &Path) -> Self {
        Self::with_home(engine, tempfile::tempdir().unwrap())
    }

    fn with_home(engine: &Path, home: TempDir) -> Self {
        let (sender, states) = channel();
        let agent = Agent::new(engine.into(), home.path(), home.path().join("engine.log"), move |state| {
            let _ = sender.send(state.clone());
        });
        Self { agent, states, home }
    }

    fn failure(&self) -> String {
        match self.agent.state().engine {
            EngineState::Failed { message } => message,
            other => panic!("it did not fail: {other:?}"),
        }
    }

    fn problem(&self) -> String {
        match self.agent.state().discovery {
            Discovery::Failed { message } => message,
            other => panic!("the discovery did not fail: {other:?}"),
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

/// Answers with `version` of the protocol, and does `on_discover` when it is asked for one.
fn speaking(version: u32, on_discover: &str) -> TempDir {
    stand_in(&format!(
        r#"import {{ createInterface }} from "node:readline";
const say = (type, replyTo, payload) => process.stdout.write(JSON.stringify({{ protocolVersion: {version}, messageId: "x", type, timestamp: new Date().toISOString(), replyTo, payload }}) + "\n");
for await (const line of createInterface({{ input: process.stdin }})) {{
  const {{ type, messageId }} = JSON.parse(line);
  if (type === "hello") say("ready", messageId, {{ engineVersion: "7" }});
  if (type === "version") say("version", messageId, {{ engineVersion: "7", nodeVersion: "1", os: "x", arch: "y" }});
  if (type === "discover") {{ {on_discover} }}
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

fn link(to: &Path, at: &Path) {
    #[cfg(unix)]
    std::os::unix::fs::symlink(to, at).unwrap();
    // A junction: a link needs a permission that Windows does not give to everyone.
    #[cfg(windows)]
    assert!(Command::new("cmd").args(["/C", "mklink", "/J"]).arg(at).arg(to).output().unwrap().status.success());
}

/// A Playwright project with two tests, in a folder of its own.
fn project() -> (TempDir, PathBuf) {
    let base = tempfile::tempdir().unwrap();
    let path = dunce::canonicalize(base.path()).unwrap().join("shop");
    fs::create_dir_all(path.join("tests")).unwrap();
    fs::write(path.join("package.json"), r#"{"devDependencies":{"@playwright/test":"1.50.0"}}"#).unwrap();
    fs::write(path.join("playwright.config.ts"), "export default {};\n").unwrap();
    fs::write(path.join("tests/pay.spec.ts"), "import { test } from '@playwright/test';\ntest('pays', async () => {});\ntest('refunds', async () => {});\n").unwrap();
    (base, path)
}

#[test]
fn the_engine_starts_says_its_version_reads_a_folder_and_ends() {
    let test = Test::new(&packaged());
    assert_eq!(test.agent.state(), State { engine: EngineState::Starting, folder: None, discovery: Discovery::None });
    test.agent.start();
    let EngineState::Ready { version } = test.agent.state().engine else { panic!("{:?}", test.agent.state()) };
    let about: serde_json::Value = serde_json::from_slice(&fs::read(packaged().join("version.json")).unwrap()).unwrap();
    assert_eq!(version.engine_version, about["version"]);
    let id = test.agent.engine_id().unwrap();
    assert!(is_alive(id));

    // Closing the window of the system changes nothing.
    let before = test.agent.state();
    test.agent.chosen(None);
    assert_eq!(test.agent.state(), before);

    // A real project of this repository.
    let demo = Path::new(HERE).join("../../../examples/playwright-demo");
    test.agent.chosen(Some(demo.clone()));
    let State { folder, discovery: Discovery::Found { project }, .. } = test.agent.state() else { panic!("{:?}", test.agent.state()) };
    let real = dunce::canonicalize(demo).unwrap().display().to_string();
    assert_eq!((folder.as_ref(), &project.path), (Some(&real), &real), "without the .. it was written with");
    assert_eq!(project.frameworks[0].id, "playwright");
    assert!(project.tests.total > 0);
    let shown: Vec<_> = test.states.try_iter().map(|state| state.discovery).collect();
    assert!(shown.contains(&Discovery::Running));

    // A cancelled second choice keeps what there was.
    let before = test.agent.state();
    test.agent.chosen(None);
    assert_eq!(test.agent.state(), before);

    test.agent.end();
    assert!(!is_alive(id));
    test.agent.start();
    assert_eq!(test.agent.engine_id(), None, "nothing starts after the end");
    let log = fs::read_to_string(test.home.path().join("engine.log")).unwrap();
    assert!(log.contains("connected") && !log.contains("protocolVersion"), "the log is apart: {log}");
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
    let (_base, path) = project();
    test.agent.chosen(Some(path.clone()));
    let first = test.agent.engine_id().unwrap();
    end_process(first);
    wait("the window was not told", || !test.is_ready());
    assert!(test.failure().contains("stopped"));

    test.agent.start();
    assert!(test.is_ready());
    let second = test.agent.engine_id().unwrap();
    assert_ne!(first, second);
    assert!(matches!(test.agent.state().discovery, Discovery::Found { .. }), "it reads the folder again");
    // Asked twice, there is still one.
    test.agent.start();
    assert_eq!(test.agent.engine_id(), Some(second));
    test.agent.end();
    assert!(!is_alive(second));
}

#[test]
fn an_engine_that_dies_while_it_reads_does_not_leave_the_window_waiting() {
    let engine = speaking(PROTOCOL, "process.exit(1);");
    let test = Test::new(engine.path());
    test.agent.start();
    let (_base, path) = project();
    test.agent.chosen(Some(path));
    assert!(test.failure().contains("stopped"));
    assert!(test.problem().contains("stopped"));
}

#[test]
fn closing_while_a_folder_is_read_does_not_wait_for_it() {
    let engine = speaking(PROTOCOL, "");
    let test = Test::new(engine.path());
    test.agent.start();
    let id = test.agent.engine_id().unwrap();
    let (_base, path) = project();
    let agent = test.agent.clone();
    let reading = std::thread::spawn(move || agent.chosen(Some(path)));
    wait("it does not read", || test.agent.state().discovery == Discovery::Running);
    let start = Instant::now();
    test.agent.end();
    reading.join().unwrap();
    assert!(start.elapsed() < Duration::from_secs(5));
    assert!(!is_alive(id));
}

#[test]
fn only_a_real_folder_of_a_project_is_authorised() {
    let test = Test::new(&packaged());
    test.agent.start();
    let (base, path) = project();
    let base = dunce::canonicalize(base.path()).unwrap();
    let refused = |folder: PathBuf| {
        test.agent.chosen(Some(folder));
        test.problem()
    };
    assert!(refused(base.join("nowhere")).contains("does not exist"));
    assert!(refused(path.join("package.json")).contains("not a folder"));
    assert!(refused(base.ancestors().last().unwrap().into()).contains("whole disk"));
    assert!(refused(std::env::home_dir().unwrap()).contains("all your files"));
    let empty = base.join("empty");
    fs::create_dir(&empty).unwrap();
    assert!(refused(empty).contains("No known test framework"));

    // Through a link, the one that is authorised is the real one.
    link(&path, &base.join("alias"));
    test.agent.chosen(Some(base.join("alias")));
    assert_eq!(test.agent.state().folder, Some(path.display().to_string()));
    assert!(matches!(test.agent.state().discovery, Discovery::Found { .. }));

    // Something inside that leads out is not followed.
    let outside = base.join("outside");
    fs::create_dir(&outside).unwrap();
    link(&outside, &path.join("tests").join("more"));
    assert!(refused(path).contains("leads outside"));
    assert!(test.is_ready(), "the engine goes on");
    test.agent.end();
}

#[test]
fn the_folder_is_remembered_while_it_is_still_the_same() {
    use qualnexa_agent::roots::Roots;
    let home = tempfile::tempdir().unwrap();
    let file = home.path().join("settings/folders.json");
    let (base, path) = project();
    let base = dunce::canonicalize(base.path()).unwrap();
    let mut roots = Roots::open(file.clone());
    assert!(roots.current().is_none());
    roots.allow(&path).unwrap();

    assert_eq!(roots.check(&path.join("tests")).unwrap(), (path.clone(), path.join("tests")));
    assert!(roots.check(&path.join("..")).is_err());
    assert!(roots.check(Path::new("tests")).is_err());
    fs::create_dir(base.join("shop-2")).unwrap();
    assert!(roots.check(&base.join("shop-2")).is_err(), "a name that starts the same is another folder");
    link(&base.join("shop-2"), &path.join("out"));
    assert!(roots.check(&path.join("out")).is_err());

    assert_eq!(Roots::open(file.clone()).current().unwrap().path, path);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(fs::metadata(&file).unwrap().permissions().mode() & 0o777, 0o600);
    }
    // Changed for a link to another place, no one authorised that.
    fs::rename(&path, base.join("moved")).unwrap();
    link(&base.join("shop-2"), &path);
    assert!(Roots::open(file.clone()).current().is_none());
    fs::write(&file, "not JSON").unwrap();
    assert!(Roots::open(file).current().is_none());
}
