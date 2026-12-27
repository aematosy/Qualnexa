//! The connection with Qualnexa: one thread does everything, one thing after
//! the other, so there is never a second heartbeat.
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;

use crate::cloud::{Cloud, CloudError, EngineHealth, EngineStatus, Pairing, PairingState};
use crate::device::{Credential, Device};
use crate::vault::Vault;

const ASK_EVERY: Duration = Duration::from_secs(2);
/// A little more than the server: it is the one that decides.
const PAIRING: Duration = Duration::from_secs(5 * 60 + 15);
const FIRST_RETRY: Duration = Duration::from_secs(2);
const LAST_RETRY: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum Connection {
    /// The system is giving the permission that was kept, and it may ask the person.
    Starting,
    /// Never allowed.
    Disconnected { message: Option<String> },
    /// Someone has to press Allow in the browser.
    Pairing,
    Expired,
    Online,
    /// It is allowed, and Qualnexa does not answer. It goes on trying.
    Offline { message: Option<String> },
    /// Qualnexa no longer allows it.
    Revoked,
    Error { message: String },
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Shown {
    pub server: String,
    pub name: String,
    #[serde(flatten)]
    pub connection: Connection,
    /// Something that does not prevent it from working.
    pub note: Option<String>,
}

enum Order {
    /// With the request of the page that asked, that shows it itself.
    Connect(Option<String>),
    Cancel,
    Engine(EngineHealth),
    Stop(Sender<()>),
}

/// What it does while no one orders anything.
enum Doing {
    Nothing,
    Waiting { pairing: Pairing, credential: Credential, until: Instant },
    Beating { credential: Credential, failures: u32, next: Instant },
}

pub struct Link {
    orders: Sender<Order>,
    shown: Arc<Mutex<Shown>>,
}

type Allowed = Box<dyn Fn(&str, Option<&Credential>) + Send>;
type Opener = Box<dyn Fn(&str) -> Result<(), String> + Send>;

struct Worker {
    cloud: Cloud,
    device: Device,
    vault: Box<dyn Vault>,
    engine: EngineHealth,
    shown: Arc<Mutex<Shown>>,
    changed: Box<dyn Fn(&Shown) + Send>,
    open: Opener,
    allowed: Allowed,
    /// Whether `allowed` has the credential.
    given: bool,
}

impl Link {
    /// `open` opens an address in the browser of the person. `allowed` receives the
    /// credential when Qualnexa accepts it, and nothing when it no longer does.
    pub fn start(
        cloud: Cloud,
        device: Device,
        vault: Box<dyn Vault>,
        changed: impl Fn(&Shown) + Send + 'static,
        open: impl Fn(&str) -> Result<(), String> + Send + 'static,
        allowed: impl Fn(&str, Option<&Credential>) + Send + 'static,
    ) -> Self {
        let first = Shown { server: cloud.server().into(), name: device.name.clone(), connection: Connection::Starting, note: None };
        let shown = Arc::new(Mutex::new(first));
        let (orders, received) = channel();
        let engine = EngineHealth { status: EngineStatus::Starting, version: None };
        let worker = Worker { cloud, device, vault, engine, shown: shown.clone(), changed: Box::new(changed), open: Box::new(open), allowed: Box::new(allowed), given: false };
        thread::spawn(move || worker.run(&received));
        Self { orders, shown }
    }

    pub fn shown(&self) -> Shown {
        self.shown.lock().expect("no one panics with it").clone()
    }

    /// Asks for permission. While it is being asked, opens the browser again.
    pub fn connect(&self) {
        let _ = self.orders.send(Order::Connect(None));
    }

    /// The same, from a page of Qualnexa: it finds `request` and asks there, without another browser.
    pub fn connect_from(&self, request: String) {
        let _ = self.orders.send(Order::Connect(Some(request)));
    }

    pub fn cancel(&self) {
        let _ = self.orders.send(Order::Cancel);
    }

    pub fn engine(&self, health: EngineHealth) {
        let _ = self.orders.send(Order::Engine(health));
    }

    /// Says goodbye. Does not wait long: the Agent is being closed.
    pub fn stop(&self) {
        let (done, ended) = channel();
        if self.orders.send(Order::Stop(done)).is_ok() {
            let _ = ended.recv_timeout(Duration::from_secs(3));
        }
    }
}

impl Worker {
    fn run(mut self, orders: &Receiver<Order>) {
        let mut doing = match self.vault.read(self.cloud.server()) {
            Ok(Some(credential)) => {
                self.show(Connection::Offline { message: None });
                Doing::Beating { credential, failures: 0, next: Instant::now() }
            }
            Ok(None) => {
                self.show(Connection::Disconnected { message: None });
                Doing::Nothing
            }
            Err(error) => {
                self.show(Connection::Disconnected { message: None });
                self.note(Some(format!("The permission of this computer could not be read from the system: {error}")));
                Doing::Nothing
            }
        };

        loop {
            let now = Instant::now();
            let order = match &doing {
                Doing::Nothing => orders.recv().map_err(|_| RecvTimeoutError::Disconnected),
                Doing::Waiting { .. } => orders.recv_timeout(ASK_EVERY),
                Doing::Beating { next, .. } => orders.recv_timeout(next.saturating_duration_since(now)),
            };
            doing = match order {
                Err(RecvTimeoutError::Disconnected) => return,
                Err(RecvTimeoutError::Timeout) => self.go_on(doing),
                Ok(Order::Connect(request)) => self.connect(doing, request.as_deref()),
                Ok(Order::Cancel) => self.cancel(doing),
                Ok(Order::Engine(health)) => self.engine_changed(doing, health),
                Ok(Order::Stop(done)) => {
                    match &doing {
                        Doing::Beating { credential, failures: 0, .. } => self.cloud.goodbye(credential),
                        Doing::Waiting { pairing, credential, .. } => self.cloud.cancel(pairing, credential),
                        _ => {}
                    }
                    let _ = done.send(());
                    return;
                }
            };
        }
    }

    fn connect(&mut self, doing: Doing, request: Option<&str>) -> Doing {
        match doing {
            Doing::Beating { .. } if request.is_none() => return doing,
            // It may have been disconnected on the web a moment ago.
            Doing::Beating { credential, failures, .. } => match self.beat(credential, failures) {
                Doing::Nothing => {}
                still => return still,
            },
            Doing::Waiting { ref pairing, .. } if request.is_none() => {
                self.open_browser(pairing);
                return doing;
            }
            // Another page asks now: the earlier request is of nobody.
            Doing::Waiting { pairing, credential, .. } => self.cloud.cancel(&pairing, &credential),
            Doing::Nothing => {}
        }
        self.show(Connection::Pairing);
        self.note(None);
        let asked = Credential::new().map_err(CloudError::Refused).and_then(|credential| {
            self.cloud.ask(&self.device, self.engine.version.as_deref(), &credential, request).map(|pairing| (pairing, credential))
        });
        match asked {
            Ok((pairing, credential)) => {
                if request.is_none() {
                    self.open_browser(&pairing);
                }
                Doing::Waiting { pairing, credential, until: Instant::now() + PAIRING }
            }
            Err(CloudError::Unreachable(message) | CloudError::Refused(message)) => {
                self.show(Connection::Disconnected { message: Some(message) });
                Doing::Nothing
            }
            Err(CloudError::Unauthorized) => {
                self.show(Connection::Disconnected { message: Some("Qualnexa did not accept the request.".into()) });
                Doing::Nothing
            }
        }
    }

    fn open_browser(&self, pairing: &Pairing) {
        if (self.open)(&pairing.address).is_err() {
            self.note(Some("The browser could not be opened. Try again.".into()));
        }
    }

    fn cancel(&self, doing: Doing) -> Doing {
        let Doing::Waiting { pairing, credential, .. } = doing else { return doing };
        self.show(Connection::Disconnected { message: None });
        self.cloud.cancel(&pairing, &credential);
        Doing::Nothing
    }

    fn engine_changed(&mut self, mut doing: Doing, health: EngineHealth) -> Doing {
        // Without an engine, the version that it had is still the installed one.
        let health = EngineHealth { version: health.version.or_else(|| self.engine.version.clone()), status: health.status };
        if self.engine != health {
            self.engine = health;
            // Told at once, unless Qualnexa is not answering: then, when it is its turn.
            if let Doing::Beating { failures: 0, next, .. } = &mut doing {
                *next = Instant::now();
            }
        }
        doing
    }

    fn go_on(&mut self, doing: Doing) -> Doing {
        match doing {
            Doing::Nothing => Doing::Nothing,
            Doing::Waiting { pairing, credential, until } => match self.cloud.state(&pairing, &credential) {
                Ok(PairingState::Authorized) => {
                    if let Err(error) = self.vault.save(self.cloud.server(), &credential) {
                        self.note(Some(format!("This computer has no safe place to keep the permission, so it will be asked again the next time: {error}")));
                    }
                    self.beat(credential, 0)
                }
                Ok(PairingState::Denied) => {
                    self.show(Connection::Disconnected { message: Some("It was not allowed.".into()) });
                    Doing::Nothing
                }
                Ok(PairingState::Expired) => {
                    self.show(Connection::Expired);
                    Doing::Nothing
                }
                // A cut in the network does not end it; the time does.
                Ok(PairingState::Pending) | Err(_) if Instant::now() < until => Doing::Waiting { pairing, credential, until },
                Ok(PairingState::Pending) | Err(_) => {
                    self.show(Connection::Expired);
                    Doing::Nothing
                }
            },
            Doing::Beating { credential, failures, .. } => self.beat(credential, failures),
        }
    }

    fn beat(&mut self, credential: Credential, failures: u32) -> Doing {
        let (failures, wait) = match self.cloud.heartbeat(&self.device, &self.engine, &credential) {
            Ok(wait) => {
                self.show(Connection::Online);
                if !std::mem::replace(&mut self.given, true) {
                    (self.allowed)(self.cloud.server(), Some(&credential));
                }
                (0, wait)
            }
            Err(CloudError::Unauthorized) => {
                self.show(Connection::Revoked);
                self.given = false;
                (self.allowed)(self.cloud.server(), None);
                if let Err(error) = self.vault.delete(self.cloud.server()) {
                    self.note(Some(format!("The permission, which no longer works, could not be deleted from the system: {error}")));
                }
                return Doing::Nothing;
            }
            Err(CloudError::Unreachable(message)) => {
                self.show(Connection::Offline { message: Some(message) });
                (failures.saturating_add(1), retry_after(failures, random()))
            }
            Err(CloudError::Refused(message)) => {
                self.show(Connection::Error { message });
                (failures.saturating_add(1), LAST_RETRY)
            }
        };
        Doing::Beating { credential, failures, next: Instant::now() + wait }
    }

    fn show(&self, connection: Connection) {
        self.change(|shown| shown.connection = connection);
    }

    fn note(&self, note: Option<String>) {
        self.change(|shown| shown.note = note);
    }

    fn change(&self, edit: impl FnOnce(&mut Shown)) {
        let mut shown = self.shown.lock().expect("no one panics with it");
        let before = shown.clone();
        edit(&mut shown);
        if *shown != before {
            (self.changed)(&shown);
        }
    }
}

/// Twice as long each time, up to a minute. `random`, from 0 to 1, spreads the
/// computers that lost the same server at the same time.
pub fn retry_after(failures: u32, random: f64) -> Duration {
    let longest = FIRST_RETRY.saturating_mul(1 << failures.min(10)).min(LAST_RETRY);
    longest.mul_f64(0.5 + random.clamp(0.0, 1.0) / 2.0)
}

fn random() -> f64 {
    let mut byte = [0u8; 1];
    let _ = getrandom::fill(&mut byte);
    f64::from(byte[0]) / 255.0
}
