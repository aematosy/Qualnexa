//! The engine as a process of the Agent: starting it, speaking to it, noticing
//! that it ended, and ending it. What it does with the tests is not known here.
use std::fs::{File, OpenOptions};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use crate::ipc::{EngineVersion, Message, PROTOCOL};

/// The first time, the system may check the whole program before it starts.
const START: Duration = Duration::from_secs(30);
/// A little more than the engine takes to cancel what it was running and tell it.
const STOP: Duration = Duration::from_secs(9);
const MAX_LINE: u64 = 8 * 1024 * 1024;
const MAX_LOG: u64 = 5 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq)]
pub enum EngineError {
    /// It could not be started, or it ended.
    NotRunning(String),
    /// It speaks another version, or something that is not the protocol.
    Incompatible(String),
    /// It does not answer.
    Silent(String),
    /// It answered that it cannot do it.
    Refused { code: String, message: String },
}

impl std::fmt::Display for EngineError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NotRunning(text) | Self::Incompatible(text) | Self::Silent(text) => f.write_str(text),
            Self::Refused { message, .. } => f.write_str(message),
        }
    }
}

/// What the reader of the engine found.
enum Heard {
    Message(Message),
    Broken(EngineError),
}

pub struct Engine {
    child: Mutex<Child>,
    /// Closing it also ends the engine, whatever way the Agent dies.
    input: Mutex<Option<ChildStdin>>,
    heard: Mutex<Receiver<Heard>>,
    stopping: Arc<AtomicBool>,
    over: Arc<AtomicBool>,
    pub version: EngineVersion,
}

impl Engine {
    /// Starts the package in `folder` and greets it. `said` receives what nobody asked for; `ended` is called once if it ends later without being asked to.
    pub fn start(folder: &Path, log: &Path, said: impl Fn(Message) + Send + 'static, ended: impl FnOnce(String) + Send + 'static) -> Result<Self, EngineError> {
        let mut child = command(folder)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(log_file(log).map_or_else(|_| Stdio::null(), Stdio::from))
            .spawn()
            .map_err(|error| EngineError::NotRunning(format!("The engine could not be started: {error}")))?;

        let output = child.stdout.take().expect("the output is piped");
        let input = child.stdin.take();
        let stopping = Arc::new(AtomicBool::new(false));
        let greeted = Arc::new(AtomicBool::new(false));
        let over = Arc::new(AtomicBool::new(false));
        let (sender, heard) = channel();
        {
            let (stopping, greeted, over) = (stopping.clone(), greeted.clone(), over.clone());
            thread::spawn(move || {
                let reason = listen(output, &sender, said);
                let _ = sender.send(Heard::Broken(reason.clone()));
                over.store(true, Ordering::SeqCst);
                if greeted.load(Ordering::SeqCst) && !stopping.load(Ordering::SeqCst) {
                    ended(reason.to_string());
                }
            });
        }

        let unknown = EngineVersion { engine_version: String::new(), node_version: String::new(), os: String::new(), arch: String::new() };
        let mut engine = Self { child: Mutex::new(child), input: Mutex::new(input), heard: Mutex::new(heard), stopping, over, version: unknown };
        match engine.greet() {
            Ok(version) => {
                engine.version = version;
                greeted.store(true, Ordering::SeqCst);
                Ok(engine)
            }
            Err(error) => {
                engine.kill();
                Err(error)
            }
        }
    }

    fn greet(&self) -> Result<EngineVersion, EngineError> {
        self.ask("hello", Some(json!({ "agentVersion": env!("CARGO_PKG_VERSION") })), "ready", START)?;
        let answer = self.ask("version", None, "version", START)?;
        payload(answer)
    }

    /// Sends a message that has no answer, or whose answer comes by itself.
    pub fn tell(&self, kind: &str, content: Option<Value>) -> Result<(), EngineError> {
        self.send(&Message::new(kind, content))
    }

    /// Sends a message and waits for its last answer. One at a time.
    fn ask(&self, kind: &str, content: Option<Value>, expected: &str, limit: Duration) -> Result<Message, EngineError> {
        let heard = self.heard.lock().expect("no one panics with it");
        let message = Message::new(kind, content);
        self.send(&message)?;
        let end = Instant::now() + limit;
        loop {
            match heard.recv_timeout(end.saturating_duration_since(Instant::now())) {
                Ok(Heard::Message(answer)) if answer.kind == "error" && answer.reply_to.as_deref() == Some(&message.message_id) => {
                    let code = answer.text("code").unwrap_or("UNKNOWN").to_owned();
                    let text = answer.text("message").unwrap_or("The engine could not do it.").to_owned();
                    return Err(if code == "PROTOCOL_MISMATCH" { EngineError::Incompatible(text) } else { EngineError::Refused { code, message: text } });
                }
                Ok(Heard::Message(answer)) if answer.kind == expected && answer.reply_to.as_deref() == Some(&message.message_id) => return Ok(answer),
                // The late answer to one that was given up.
                Ok(Heard::Message(_)) => {}
                Ok(Heard::Broken(error)) => return Err(error),
                Err(RecvTimeoutError::Timeout) => return Err(EngineError::Silent("The engine does not answer.".into())),
                Err(RecvTimeoutError::Disconnected) => return Err(EngineError::NotRunning("The engine is not running.".into())),
            }
        }
    }

    fn send(&self, message: &Message) -> Result<(), EngineError> {
        let mut line = serde_json::to_vec(message).expect("a message is always JSON");
        line.push(b'\n');
        let mut input = self.input.lock().expect("no one panics with it");
        input
            .as_mut()
            .ok_or(())
            .and_then(|input| input.write_all(&line).and_then(|()| input.flush()).map_err(|_| ()))
            .map_err(|()| EngineError::NotRunning("The engine is not running.".into()))
    }

    /// It ended, or it stopped being understood.
    pub fn is_over(&self) -> bool {
        self.over.load(Ordering::SeqCst)
    }

    pub fn id(&self) -> u32 {
        self.child.lock().expect("no one panics with it").id()
    }

    /// Asks it to end and waits; ends it if it does not.
    pub fn stop(&self) {
        self.stopping.store(true, Ordering::SeqCst);
        let _ = self.send(&Message::new("shutdown", None));
        self.input.lock().expect("no one panics with it").take();
        let end = Instant::now() + STOP;
        while Instant::now() < end {
            if matches!(self.child.lock().expect("no one panics with it").try_wait(), Ok(Some(_)) | Err(_)) {
                return;
            }
            thread::sleep(Duration::from_millis(20));
        }
        self.kill();
    }

    fn kill(&self) {
        self.stopping.store(true, Ordering::SeqCst);
        self.input.lock().expect("no one panics with it").take();
        let mut child = self.child.lock().expect("no one panics with it");
        let _ = child.kill();
        let _ = child.wait();
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        self.stop();
    }
}

/// What the launcher of the package does, without a shell in between: on Windows
/// it would leave a window, and ending it would not end the engine.
fn command(folder: &Path) -> Command {
    let node: PathBuf = folder.join("runtime").join(if cfg!(windows) { "node.exe" } else { "node" });
    let mut command = Command::new(node);
    command.arg("--use-system-ca").arg(folder.join("engine").join("engine.mjs")).arg("ipc");
    for (name, value) in crate::terminal::environment() {
        command.env(name, value);
    }
    if let Some(options) = std::env::var_os("NODE_OPTIONS") {
        command.env("QUALNEXA_PROJECT_NODE_OPTIONS", options).env_remove("NODE_OPTIONS");
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

fn log_file(path: &Path) -> std::io::Result<File> {
    if let Some(folder) = path.parent() {
        std::fs::create_dir_all(folder)?;
    }
    let start_again = std::fs::metadata(path).is_ok_and(|about| about.len() > MAX_LOG);
    OpenOptions::new().create(true).write(true).append(!start_again).truncate(start_again).open(path)
}

/// Reads messages until there are no more, or one is not of this protocol. Says why it stopped.
fn listen(output: impl Read, sender: &Sender<Heard>, said: impl Fn(Message)) -> EngineError {
    let mut output = BufReader::new(output);
    loop {
        let mut line = Vec::new();
        match (&mut output).take(MAX_LINE).read_until(b'\n', &mut line) {
            Ok(0) | Err(_) => return EngineError::NotRunning("The engine stopped.".into()),
            Ok(_) => {}
        }
        // The version first: another one may write the rest in another way.
        let value: Value = match serde_json::from_slice(&line) {
            Ok(value) => value,
            Err(_) => return not_understood("it is not a message"),
        };
        match value["protocolVersion"].as_u64() {
            Some(version) if version == u64::from(PROTOCOL) => {}
            Some(version) => return EngineError::Incompatible(format!("This engine is not of this Agent: it speaks version {version} of the protocol and the Agent version {PROTOCOL}.")),
            None => return not_understood("it has no version"),
        }
        match serde_json::from_value::<Message>(value) {
            Ok(message) if message.reply_to.is_none() => said(message),
            Ok(message) => {
                if sender.send(Heard::Message(message)).is_err() {
                    return EngineError::NotRunning("The engine is not being used.".into());
                }
            }
            Err(error) => return not_understood(&error.to_string()),
        }
    }
}

fn payload<T: serde::de::DeserializeOwned>(message: Message) -> Result<T, EngineError> {
    serde_json::from_value(message.payload.unwrap_or_default()).map_err(|error| not_understood(&error.to_string()))
}

fn not_understood(why: &str) -> EngineError {
    EngineError::Incompatible(format!("The engine said something that the Agent does not understand: {why}."))
}
