//! What the Agent does and what its window shows. The window only draws `State`.
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, Weak};

use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::device::Credential;
use crate::engine::Engine;
use crate::folder;
use crate::ipc::{EngineVersion, Message};

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum EngineState {
    Starting,
    Ready { version: EngineVersion },
    Failed { message: String },
}

/// What the engine does for Qualnexa, as it tells it.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Work {
    /// Names of the projects that can be run from Qualnexa.
    #[serde(default)]
    pub projects: Vec<String>,
    /// The one that is running.
    pub running: Option<String>,
    /// Why it stopped working.
    pub message: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct State {
    pub engine: EngineState,
    pub work: Work,
}

/// What the engine needs to work for a Qualnexa.
struct Access {
    server: String,
    credential: Credential,
}

pub struct Agent {
    engine_folder: PathBuf,
    /// Where the engine keeps the folders that were chosen and what it runs.
    work_folder: PathBuf,
    log: PathBuf,
    engine: Mutex<Option<Arc<Engine>>>,
    access: Mutex<Option<Access>>,
    state: Mutex<State>,
    changed: Box<dyn Fn(&State) + Send + Sync>,
    /// Opens the window to choose a folder; its answer comes to `chosen` with the same text.
    pick: Box<dyn Fn(String) + Send + Sync>,
    /// Nobody waits any more for that window.
    unpick: Box<dyn Fn() + Send + Sync>,
    /// Starting and stopping, one after the other.
    turn: Mutex<bool>,
}

impl Agent {
    /// `settings` is the folder of the Agent; `changed` is called with each new state.
    pub fn new(
        engine_folder: PathBuf,
        settings: &Path,
        log: PathBuf,
        changed: impl Fn(&State) + Send + Sync + 'static,
        pick: impl Fn(String) + Send + Sync + 'static,
        unpick: impl Fn() + Send + Sync + 'static,
    ) -> Arc<Self> {
        Arc::new(Self {
            engine_folder,
            work_folder: settings.join("engine"),
            log,
            engine: Mutex::new(None),
            access: Mutex::new(None),
            state: Mutex::new(State { engine: EngineState::Starting, work: Work::default() }),
            changed: Box::new(changed),
            pick: Box::new(pick),
            unpick: Box::new(unpick),
            turn: Mutex::new(false),
        })
    }

    pub fn state(&self) -> State {
        self.state.lock().expect("no one panics with it").clone()
    }

    fn change(&self, edit: impl FnOnce(&mut State)) {
        let mut state = self.state.lock().expect("no one panics with it");
        edit(&mut state);
        (self.changed)(&state);
    }

    /// Starts the engine, or starts it again.
    pub fn start(self: &Arc<Self>) {
        let ended = self.turn.lock().expect("no one panics with it");
        if *ended || matches!(self.state().engine, EngineState::Ready { .. }) {
            return;
        }
        self.engine.lock().expect("no one panics with it").take();
        self.change(|state| state.engine = EngineState::Starting);

        let (listening, dying): (Weak<Self>, Weak<Self>) = (Arc::downgrade(self), Arc::downgrade(self));
        let started = Engine::start(
            &self.engine_folder,
            &self.log,
            move |message| {
                if let Some(agent) = listening.upgrade() {
                    agent.heard(&message);
                }
            },
            move |reason| {
                if let Some(agent) = dying.upgrade() {
                    agent.lost(reason);
                }
            },
        );
        match started {
            Ok(engine) => {
                let engine = Arc::new(engine);
                *self.engine.lock().expect("no one panics with it") = Some(engine.clone());
                self.change(|state| state.engine = EngineState::Ready { version: engine.version.clone() });
                // It may have ended before it was ready for the window.
                if engine.is_over() {
                    return self.lost("The engine stopped.".into());
                }
                self.put_to_work();
            }
            Err(error) => self.change(|state| state.engine = EngineState::Failed { message: error.to_string() }),
        }
    }

    fn lost(&self, reason: String) {
        (self.unpick)();
        self.change(|state| *state = State { engine: EngineState::Failed { message: reason }, work: Work::default() });
    }

    /// Something that the engine says without being asked.
    fn heard(&self, message: &Message) {
        match message.kind.as_str() {
            "work.state" => {
                if let Some(work) = message.payload.clone().and_then(|payload| serde_json::from_value(payload).ok()) {
                    self.change(|state| state.work = work);
                }
            }
            "folder.needed" => {
                if let Some(id) = message.text("id") {
                    (self.pick)(id.into());
                }
            }
            _ => {}
        }
    }

    /// Qualnexa allows this computer with that credential; with nothing, it no longer does.
    pub fn allow(&self, server: &str, credential: Option<&Credential>) {
        *self.access.lock().expect("no one panics with it") = credential.map(|credential| Access { server: server.into(), credential: credential.clone() });
        self.put_to_work();
    }

    /// The credential goes by the input of the engine: no file, argument or environment has it.
    fn put_to_work(&self) {
        let access = self.access.lock().expect("no one panics with it");
        let Some(engine) = self.engine.lock().expect("no one panics with it").clone() else { return };
        // One that ended says it by itself.
        let _ = match &*access {
            Some(Access { server, credential }) => {
                engine.tell("work.start", Some(json!({ "server": server, "token": credential.reveal(), "directory": self.work_folder })))
            }
            None => {
                (self.unpick)();
                engine.tell("work.stop", None)
            }
        };
    }

    /// What the person chose for the request `id`; nothing when they closed the window.
    pub fn chosen(&self, id: &str, chosen: Option<PathBuf>) {
        let answer = match chosen.as_deref().map(folder::check) {
            None => json!({ "id": id }),
            Some(Ok(path)) => json!({ "id": id, "path": path }),
            Some(Err(problem)) => json!({ "id": id, "problem": problem }),
        };
        if let Some(engine) = self.engine.lock().expect("no one panics with it").clone() {
            let _ = engine.tell("folder.chosen", Some(answer));
        }
    }

    /// The process of the engine, while there is one.
    pub fn engine_id(&self) -> Option<u32> {
        self.engine.lock().expect("no one panics with it").as_ref().map(|engine| engine.id())
    }

    /// Ends the engine, that cancels what it was running. Nothing can be started afterwards.
    pub fn end(&self) {
        // First the one that works; then the one that was starting, if it was.
        for _ in 0..250 {
            let working = self.engine.lock().expect("no one panics with it").take();
            if let Some(engine) = working {
                engine.stop();
            }
            if let Ok(mut ended) = self.turn.try_lock() {
                *ended = true;
                let started = self.engine.lock().expect("no one panics with it").take();
                if let Some(engine) = started {
                    engine.stop();
                }
                return;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        // One that never answered ends with the Agent, when its input is closed.
    }
}
