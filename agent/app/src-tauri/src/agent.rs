//! What the Agent does and what its window shows. The window only draws `State`.
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, Weak};

use serde::Serialize;

use crate::engine::{Engine, EngineError};
use crate::ipc::{EngineVersion, Project};
use crate::roots::Roots;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum EngineState {
    Starting,
    Ready { version: EngineVersion },
    Failed { message: String },
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum Discovery {
    None,
    Running,
    Found { project: Project },
    Failed { message: String },
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct State {
    pub engine: EngineState,
    /// The authorised folder.
    pub folder: Option<String>,
    pub discovery: Discovery,
}

pub struct Agent {
    engine_folder: PathBuf,
    log: PathBuf,
    engine: Mutex<Option<Arc<Engine>>>,
    roots: Mutex<Roots>,
    state: Mutex<State>,
    changed: Box<dyn Fn(&State) + Send + Sync>,
    /// Starting, stopping and reading a folder, one after the other.
    turn: Mutex<bool>,
}

impl Agent {
    /// `settings` is the folder of the Agent; `changed` is called with each new state.
    pub fn new(engine_folder: PathBuf, settings: &Path, log: PathBuf, changed: impl Fn(&State) + Send + Sync + 'static) -> Arc<Self> {
        let roots = Roots::open(settings.join("folders.json"));
        let folder = roots.current().map(|root| root.path.display().to_string());
        Arc::new(Self {
            engine_folder,
            log,
            engine: Mutex::new(None),
            roots: Mutex::new(roots),
            state: Mutex::new(State { engine: EngineState::Starting, folder, discovery: Discovery::None }),
            changed: Box::new(changed),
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

    /// Starts the engine, or starts it again. Then reads the folder that was authorised before.
    pub fn start(self: &Arc<Self>) {
        let ended = self.turn.lock().expect("no one panics with it");
        if *ended || matches!(self.state().engine, EngineState::Ready { .. }) {
            return;
        }
        self.engine.lock().expect("no one panics with it").take();
        self.change(|state| state.engine = EngineState::Starting);

        let agent: Weak<Self> = Arc::downgrade(self);
        let started = Engine::start(&self.engine_folder, &self.log, move |reason| {
            if let Some(agent) = agent.upgrade() {
                agent.lost(reason);
            }
        });
        match started {
            Ok(engine) => {
                let engine = Arc::new(engine);
                *self.engine.lock().expect("no one panics with it") = Some(engine.clone());
                self.change(|state| state.engine = EngineState::Ready { version: engine.version.clone() });
                // It may have ended before it was ready for the window.
                if engine.is_over() {
                    return self.lost("The engine stopped.".into());
                }
                self.read_folder();
            }
            Err(error) => self.change(|state| state.engine = EngineState::Failed { message: error.to_string() }),
        }
    }

    fn lost(&self, reason: String) {
        self.change(|state| {
            state.engine = EngineState::Failed { message: reason };
            if state.discovery == Discovery::Running {
                state.discovery = Discovery::None;
            }
        });
    }

    /// What the person chose in the window of the system; nothing when they closed it.
    pub fn chosen(&self, folder: Option<PathBuf>) {
        let Some(folder) = folder else { return };
        let ended = self.turn.lock().expect("no one panics with it");
        if *ended {
            return;
        }
        let allowed = self.roots.lock().expect("no one panics with it").allow(&folder);
        match allowed {
            Ok(path) => {
                // Also when there is no engine to read it.
                self.change(|state| state.folder = Some(path.display().to_string()));
                self.read_folder();
            }
            // The one of before stays authorised, but it is not the one that was chosen now.
            Err(message) => self.change(|state| {
                state.folder = None;
                state.discovery = Discovery::Failed { message: format!("{}: {message}", folder.display()) };
            }),
        }
    }

    /// Asks the engine what there is in the authorised folder.
    fn read_folder(&self) {
        let Some(engine) = self.engine.lock().expect("no one panics with it").clone() else { return };
        let checked = {
            let roots = self.roots.lock().expect("no one panics with it");
            let Some(path) = roots.current().map(|root| root.path.clone()) else { return };
            roots.check(&path)
        };
        let shown = checked.as_ref().ok().map(|(_, path)| path.display().to_string());
        self.change(|state| {
            state.folder = shown;
            state.discovery = Discovery::Running;
        });
        let found = checked.and_then(|(root, path)| {
            engine.discover(&root.to_string_lossy(), &path.to_string_lossy()).map_err(|error| {
                // Whatever it was reading, it is not known how it is.
                if !matches!(error, EngineError::Refused { .. }) {
                    engine.stop();
                    self.lost(error.to_string());
                }
                error.to_string()
            })
        });
        self.change(|state| {
            state.discovery = match found {
                Ok(project) => Discovery::Found { project },
                Err(message) => Discovery::Failed { message },
            }
        });
    }

    /// The process of the engine, while there is one.
    pub fn engine_id(&self) -> Option<u32> {
        self.engine.lock().expect("no one panics with it").as_ref().map(|engine| engine.id())
    }

    /// Ends the engine. Nothing can be started afterwards.
    pub fn end(&self) {
        // First the engine: something may be waiting for its answer. Then the one that was starting, if it was.
        for _ in 0..250 {
            if let Some(engine) = self.engine.lock().expect("no one panics with it").take() {
                engine.stop();
            }
            if let Ok(mut ended) = self.turn.try_lock() {
                *ended = true;
                if let Some(engine) = self.engine.lock().expect("no one panics with it").take() {
                    engine.stop();
                }
                return;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        // One that never answered ends with the Agent, when its input is closed.
    }
}
