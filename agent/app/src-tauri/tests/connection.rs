//! The connection with Qualnexa, against a small server that answers as the
//! test says. The real one is used in `test/pairing_e2e.mjs`.
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use qualnexa_agent::cloud::{Cloud, EngineHealth, EngineStatus};
use qualnexa_agent::connection::{Connection, Link, retry_after};
use qualnexa_agent::device::{Credential, Device};
use qualnexa_agent::vault::{MemoryVault, SystemVault, Vault};
use serde_json::Value;

#[derive(Debug, Clone)]
struct Asked {
    path: String,
    token: String,
    body: Value,
}

type Answers = Box<dyn Fn(&Asked) -> (u16, String) + Send>;

struct Server {
    address: String,
    asked: Arc<Mutex<Vec<Asked>>>,
    answers: Arc<Mutex<Answers>>,
}

const ID: &str = "pairing-session-0123456789abcdef";
const OK_BEAT: &str = r#"{"status":"ONLINE","nextMs":1000}"#;

impl Server {
    fn start(answers: impl Fn(&Asked) -> (u16, String) + Send + 'static) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let server = Self { address, asked: Arc::default(), answers: Arc::new(Mutex::new(Box::new(answers))) };
        let (asked, answers) = (server.asked.clone(), server.answers.clone());
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let mut reader = BufReader::new(stream);
                let (mut path, mut token, mut length) = (String::new(), String::new(), 0);
                loop {
                    let mut line = String::new();
                    if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                        break;
                    }
                    if path.is_empty() {
                        path = line.split(' ').nth(1).unwrap_or_default().trim_start_matches("/api/runner/v1").into();
                    }
                    if let Some((name, value)) = line.split_once(": ") {
                        match name.to_lowercase().as_str() {
                            "content-length" => length = value.trim().parse().unwrap(),
                            "authorization" => token = value.trim().trim_start_matches("Bearer ").into(),
                            _ => {}
                        }
                    }
                }
                let mut body = vec![0; length];
                reader.read_exact(&mut body).unwrap();
                let one = Asked { path, token, body: serde_json::from_slice(&body).unwrap_or_default() };
                let (status, text) = (answers.lock().unwrap())(&one);
                asked.lock().unwrap().push(one);
                let _ = write!(reader.get_mut(), "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{text}", text.len());
            }
        });
        server
    }

    fn now(&self, answers: impl Fn(&Asked) -> (u16, String) + Send + 'static) {
        *self.answers.lock().unwrap() = Box::new(answers);
    }

    fn asked(&self, path: &str) -> Vec<Asked> {
        self.asked.lock().unwrap().iter().filter(|one| one.path.starts_with(path)).cloned().collect()
    }
}

/// Everything allowed.
fn allowing(asked: &Asked) -> (u16, String) {
    match asked.path.as_str() {
        "/pairings" => (201, format!(r#"{{"id":"{ID}","expiresAt":"2030-01-01T00:00:00Z"}}"#)),
        path if path.ends_with("/status") => (200, r#"{"status":"AUTHORIZED"}"#.into()),
        "/heartbeat" => (200, OK_BEAT.into()),
        _ => (200, r#"{"ok":true}"#.into()),
    }
}

/// A vault that outlives the Agent, as the one of the system.
#[derive(Clone, Default)]
struct Shared(Arc<MemoryVault>);
impl Vault for Shared {
    fn read(&self, server: &str) -> Result<Option<Credential>, String> {
        self.0.read(server)
    }
    fn save(&self, server: &str, credential: &Credential) -> Result<(), String> {
        self.0.save(server, credential)
    }
    fn delete(&self, server: &str) -> Result<(), String> {
        self.0.delete(server)
    }
}

/// There is no safe place in this system.
struct Broken;
impl Vault for Broken {
    fn read(&self, _: &str) -> Result<Option<Credential>, String> {
        Err("no keyring".into())
    }
    fn save(&self, _: &str, _: &Credential) -> Result<(), String> {
        Err("no keyring".into())
    }
    fn delete(&self, _: &str) -> Result<(), String> {
        Err("no keyring".into())
    }
}

struct Test {
    link: Link,
    opened: Arc<Mutex<Vec<String>>>,
    /// What the engine receives: a credential, or that there is none.
    allowed: Arc<Mutex<Vec<Option<Credential>>>>,
}

fn agent(server: &Server, home: &Path, vault: impl Vault + 'static) -> Test {
    let opened: Arc<Mutex<Vec<String>>> = Arc::default();
    let browser = opened.clone();
    let allowed: Arc<Mutex<Vec<Option<Credential>>>> = Arc::default();
    let engine = allowed.clone();
    let address = server.address.clone();
    let link = Link::start(Cloud::new(&server.address).unwrap(), Device::open(&home.join("device.json")).unwrap(), Box::new(vault), |_| {}, move |address| {
        browser.lock().unwrap().push(address.into());
        Ok(())
    }, move |given, credential| {
        assert_eq!(given, address);
        engine.lock().unwrap().push(credential.cloned());
    });
    Test { link, opened, allowed }
}

impl Test {
    fn until(&self, what: &str, done: impl Fn(&Connection) -> bool) {
        wait(what, || done(&self.link.shown().connection));
    }
    fn online(&self) {
        self.until("it is not online", |state| *state == Connection::Online);
    }
}

fn wait(what: &str, done: impl Fn() -> bool) {
    let end = Instant::now() + Duration::from_secs(20);
    while !done() {
        assert!(Instant::now() < end, "{what}");
        std::thread::sleep(Duration::from_millis(10));
    }
}

#[test]
fn it_is_allowed_once_and_remembered() {
    let (home, vault) = (tempfile::tempdir().unwrap(), Shared::default());
    let server = Server::start(allowing);
    let test = agent(&server, home.path(), vault.clone());
    test.until("it does not say that it is not connected", |state| *state == Connection::Disconnected { message: None });
    test.link.engine(EngineHealth { status: EngineStatus::Ready, version: Some("0.3.0".into()) });
    test.link.connect();
    test.online();

    let asked = &server.asked("/pairings")[0];
    let credential = vault.read(&server.address).unwrap().unwrap();
    assert_eq!(*test.opened.lock().unwrap(), [format!("{}/#/pair/{ID}", server.address)], "one address, without a credential");
    assert_eq!((asked.token.as_str(), asked.body["hash"].as_str().unwrap()), ("", credential.hash().as_str()));
    assert!(!asked.body.to_string().contains(credential.reveal()));
    let beat = &server.asked("/heartbeat")[0];
    assert_eq!((beat.token.as_str(), beat.body["engine"].as_str(), beat.body["engineVersion"].as_str()), (credential.reveal(), Some("READY"), Some("0.3.0")));
    let device = beat.body["deviceId"].clone();
    assert_eq!(device, asked.body["deviceId"]);
    assert_ne!(device, ID);
    test.link.stop();
    assert_eq!(server.asked("/goodbye").len(), 1);

    // Opened again: without the browser nor another request.
    let again = agent(&server, home.path(), vault);
    again.online();
    assert!(again.opened.lock().unwrap().is_empty());
    assert_eq!(server.asked("/pairings").iter().filter(|one| one.path == "/pairings").count(), 1);
    assert_eq!(server.asked("/heartbeat").last().unwrap().body["deviceId"], device);
    again.link.stop();

    // Nothing of the credential in the files of the Agent.
    for file in std::fs::read_dir(home.path()).unwrap().flatten() {
        assert!(!std::fs::read_to_string(file.path()).unwrap().contains(credential.reveal().split('_').nth(2).unwrap()));
    }
    assert_eq!(format!("{credential:?}"), "Credential(hidden)");
}

#[test]
fn no_and_too_late_can_be_tried_again() {
    let (home, server) = (tempfile::tempdir().unwrap(), Server::start(allowing));
    let test = agent(&server, home.path(), MemoryVault::default());
    let with = |status: &'static str| move |asked: &Asked| if asked.path.ends_with("/status") { (200, format!(r#"{{"status":"{status}"}}"#)) } else { allowing(asked) };

    server.now(with("EXPIRED"));
    test.link.connect();
    test.until("it did not expire", |state| *state == Connection::Expired);
    server.now(with("DENIED"));
    test.link.connect();
    test.until("it was not refused", |state| matches!(state, Connection::Disconnected { message: Some(text) } if text.contains("not allowed")));

    // Each time it is another credential.
    let hashes: Vec<_> = server.asked("/pairings").into_iter().filter(|one| one.path == "/pairings").map(|one| one.body["hash"].to_string()).collect();
    assert_eq!(hashes.len(), 2);
    assert_ne!(hashes[0], hashes[1]);

    server.now(with("PENDING"));
    test.link.connect();
    test.until("it does not wait", |state| *state == Connection::Pairing);
    wait("the browser did not open", || test.opened.lock().unwrap().len() == 3);
    test.link.connect();
    wait("the browser did not open again", || test.opened.lock().unwrap().len() == 4);
    assert_eq!(server.asked("/pairings").iter().filter(|one| one.path == "/pairings").count(), 3, "it is the same request");
    test.link.cancel();
    test.until("it was not cancelled", |state| *state == Connection::Disconnected { message: None });
    assert!(server.asked("/heartbeat").is_empty());

    // A server that does not answer is not a refusal.
    server.now(|_| (503, "<html>".into()));
    test.link.connect();
    test.until("it does not say it", |state| matches!(state, Connection::Disconnected { message: Some(text) } if text.contains("503")));
}

#[test]
fn a_cut_is_waited_for_and_there_is_one_heartbeat() {
    let (home, server) = (tempfile::tempdir().unwrap(), Server::start(allowing));
    let test = agent(&server, home.path(), MemoryVault::default());
    test.link.connect();
    test.online();
    // Pressed many times, and with the engine changing, there is still one.
    for _ in 0..20 {
        test.link.connect();
        test.link.engine(EngineHealth { status: EngineStatus::Ready, version: Some("1".into()) });
    }
    let before = server.asked("/heartbeat").len();
    std::thread::sleep(Duration::from_millis(3_200));
    let beats = server.asked("/heartbeat").len() - before;
    assert!((2..=5).contains(&beats), "{beats} in 3 seconds, one each second");

    // Also when a proxy answers 401 or 404 of its own.
    for status in [503, 401, 404] {
        server.now(move |_| (status, "<html>not Qualnexa</html>".into()));
        test.until("it does not notice", |state| matches!(state, Connection::Offline { message: Some(_) }));
        server.now(allowing);
        test.online();
    }
    assert_eq!(server.asked("/pairings").iter().filter(|one| one.path == "/pairings").count(), 1, "it never asks for permission again");
    test.link.stop();
}

#[test]
fn an_engine_that_dies_is_told_at_once() {
    let (home, server) = (tempfile::tempdir().unwrap(), Server::start(|asked| if asked.path == "/heartbeat" { (200, r#"{"nextMs":60000}"#.into()) } else { allowing(asked) }));
    let test = agent(&server, home.path(), MemoryVault::default());
    test.link.engine(EngineHealth { status: EngineStatus::Ready, version: Some("0.3.0".into()) });
    test.link.connect();
    test.online();
    for (status, shown) in [(EngineStatus::Error, "ERROR"), (EngineStatus::Ready, "READY")] {
        test.link.engine(EngineHealth { status, version: None });
        wait("it was not told", || server.asked("/heartbeat").last().unwrap().body["engine"] == shown);
        assert_eq!(server.asked("/heartbeat").last().unwrap().body["engineVersion"], "0.3.0");
        assert_eq!(test.link.shown().connection, Connection::Online, "the Agent is still there");
    }
}

#[test]
fn one_that_is_disconnected_forgets_its_credential() {
    let (home, vault, server) = (tempfile::tempdir().unwrap(), Shared::default(), Server::start(allowing));
    let test = agent(&server, home.path(), vault.clone());
    test.link.connect();
    test.online();
    let revoked = |asked: &Asked| if asked.path == "/heartbeat" { (401, r#"{"code":"unknown_computer","message":"No."}"#.to_owned()) } else { allowing(asked) };
    server.now(revoked);
    test.until("it does not notice", |state| *state == Connection::Revoked);
    wait("the engine keeps working", || test.allowed.lock().unwrap().len() == 2);
    assert!(matches!(test.allowed.lock().unwrap()[..], [Some(_), None]), "once each");
    assert!(vault.read(&server.address).unwrap().is_none());
    let beats = server.asked("/heartbeat").len();
    std::thread::sleep(Duration::from_millis(1_500));
    assert_eq!(server.asked("/heartbeat").len(), beats, "it stops asking");

    // Opened again it is not connected, and it can be allowed again as the same computer.
    test.link.stop();
    let again = agent(&server, home.path(), vault);
    std::thread::sleep(Duration::from_millis(300));
    assert_eq!(again.link.shown().connection, Connection::Disconnected { message: None });
    server.now(allowing);
    again.link.connect();
    again.online();
    let devices: Vec<_> = server.asked("/pairings").into_iter().filter(|one| one.path == "/pairings").map(|one| one.body["deviceId"].clone()).collect();
    assert_eq!(devices[0], devices[1]);
}

#[test]
fn without_a_safe_place_it_works_and_says_so() {
    let (home, server) = (tempfile::tempdir().unwrap(), Server::start(allowing));
    let test = agent(&server, home.path(), Broken);
    test.link.connect();
    test.online();
    assert!(test.link.shown().note.unwrap().contains("no safe place"));
    let files: Vec<_> = std::fs::read_dir(home.path()).unwrap().flatten().map(|file| file.file_name()).collect();
    assert_eq!(files, ["device.json"], "it is not written anywhere");
}

/// With the real Keychain, Credential Manager or Secret Service.
#[test]
fn the_system_keeps_the_credential() {
    let vault = SystemVault::new(&format!("com.qualnexa.agent.test-{}", std::process::id()));
    if let (Err(error), true) = (vault.read("https://a.test"), std::env::var_os("CI").is_none()) {
        return eprintln!("NOT TESTED: this system has no safe place: {error}");
    }
    let credential = Credential::new().unwrap();
    assert!(vault.read("https://a.test").unwrap().is_none());
    vault.save("https://a.test", &credential).unwrap();
    assert!(vault.read("https://a.test").unwrap().unwrap() == credential);
    assert!(vault.read("https://b.test").unwrap().is_none(), "each server has its own");
    vault.delete("https://a.test").unwrap();
    vault.delete("https://a.test").unwrap();
    assert!(vault.read("https://a.test").unwrap().is_none());
}

#[test]
fn the_waits_grow_up_to_a_minute_and_the_address_is_safe() {
    let longest: Vec<_> = (0..8).map(|failures| retry_after(failures, 1.0).as_secs()).collect();
    assert_eq!(longest, [2, 4, 8, 16, 32, 60, 60, 60]);
    assert_eq!(retry_after(99, 0.0), Duration::from_secs(30));
    for bad in ["http://qualnexa.onrender.com", "http://127.0.0.1.evil.test", "file:///etc", "qualnexa"] {
        assert!(Cloud::new(bad).is_err(), "{bad}");
    }
    assert_eq!(Cloud::new("https://qualnexa.onrender.com/x?y").unwrap().server(), "https://qualnexa.onrender.com");
}

#[test]
fn the_web_asks_right_after_disconnecting_it() {
    let (home, server) = (tempfile::tempdir().unwrap(), Server::start(allowing));
    let test = agent(&server, home.path(), MemoryVault::default());
    test.link.connect();
    test.online();
    let page = "3f0c5a52-7d3f-4f0e-9d53-0d6f7a3b1c11";
    // The Agent does not know yet that it was disconnected.
    server.now(|asked| if asked.path == "/heartbeat" { (401, r#"{"code":"unknown_computer","message":"No."}"#.to_owned()) } else if asked.path.ends_with("/status") { (200, r#"{"status":"PENDING"}"#.to_owned()) } else { allowing(asked) });
    test.link.connect_from(page.into());
    test.until("it did not ask again", |state| *state == Connection::Pairing);
    wait("the request was not sent", || server.asked("/pairings").iter().any(|one| one.body["request"] == page));
    assert_eq!(test.opened.lock().unwrap().len(), 1, "the page that asked shows it: no other browser");
}
