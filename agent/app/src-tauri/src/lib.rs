//! The Agent of Qualnexa: a window to connect this computer, and the engine.
//! Once someone allowed it, the window closes and the Agent goes on in the
//! background: everything else is done in Qualnexa. The engine works for it, and
//! the Agent opens the window of the system when a folder has to be chosen.
pub mod agent;
pub mod cloud;
pub mod connection;
pub mod device;
pub mod engine;
mod files;
mod folder;
pub mod ipc;
#[cfg(target_os = "macos")]
mod panel;
mod terminal;
#[cfg(not(target_os = "linux"))]
mod tray;
pub mod vault;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager, RunEvent, WindowEvent};
#[cfg(not(target_os = "macos"))]
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use agent::{Agent, EngineState, State};
use cloud::{Cloud, EngineHealth, EngineStatus};
use connection::{Connection, Link};
use device::Device;
use vault::{MemoryVault, SystemVault, Vault};

type Shared<'a> = tauri::State<'a, Arc<Agent>>;
type Linked<'a> = tauri::State<'a, Arc<Link>>;

/// For the person to see that it is connected before the window closes.
const SEEN: Duration = Duration::from_millis(2_500);

#[tauri::command]
fn get_state(agent: Shared, link: Linked) -> Value {
    // The page was loaded, and it can speak to the app.
    eprintln!("Window ready.");
    json!({ "agent": agent.state(), "cloud": link.shown() })
}

#[tauri::command]
fn retry_engine(agent: Shared) {
    let agent = agent.inner().clone();
    thread::spawn(move || agent.start());
}

/// The browser asks for permission; the page never sees the address nor the credential.
#[tauri::command]
fn connect(link: Linked) {
    link.connect();
}

#[tauri::command]
fn cancel_connect(link: Linked) {
    link.cancel();
}

#[tauri::command]
fn open_qualnexa(app: AppHandle, link: Linked) -> Result<(), String> {
    app.opener().open_url(format!("{}/#/projects", link.shown().server), None::<&str>).map_err(|error| error.to_string())
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

pub(crate) fn show_window(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn hide_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
    // Without a window it is not one more app of the Dock: only its icon in the menu bar.
    #[cfg(target_os = "macos")]
    let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
}

/// Whether Qualnexa allows this computer: then, the Agent goes on without its window.
fn is_allowed(app: &AppHandle) -> bool {
    matches!(app.state::<Arc<Link>>().shown().connection, Connection::Online | Connection::Offline { .. } | Connection::Error { .. })
}

/// Someone asked in Qualnexa to choose a folder. It opens over the browser, in
/// front of the person: neither Qualnexa nor the page gives or receives a path.
fn choose_folder(app: &AppHandle, id: String) {
    static OPEN: AtomicBool = AtomicBool::new(false);
    if OPEN.swap(true, Ordering::SeqCst) {
        return;
    }
    let agent = app.state::<Arc<Agent>>().inner().clone();
    let answer = move |folder: Option<PathBuf>| {
        OPEN.store(false, Ordering::SeqCst);
        thread::spawn(move || agent.chosen(&id, folder));
    };
    const TITLE: &str = "Choose the folder of your tests";
    #[cfg(target_os = "macos")]
    let _ = app.run_on_main_thread(move || panel::open(TITLE, answer));
    #[cfg(not(target_os = "macos"))]
    app.dialog().file().set_title(TITLE).pick_folder(move |folder| answer(folder.and_then(|folder| folder.into_path().ok())));
}

fn health_of(state: &State) -> EngineHealth {
    match &state.engine {
        EngineState::Starting => EngineHealth { status: EngineStatus::Starting, version: None },
        EngineState::Ready { version } => EngineHealth { status: EngineStatus::Ready, version: Some(version.engine_version.clone()) },
        EngineState::Failed { .. } => EngineHealth { status: EngineStatus::Error, version: None },
    }
}

/// macOS slows down an app whose window is covered, and Qualnexa would think
/// that it is not there. The computer can still sleep.
fn stay_awake() {
    #[cfg(target_os = "macos")]
    {
        use objc2_foundation::{NSActivityOptions, NSProcessInfo, ns_string};
        let activity = NSProcessInfo::processInfo().beginActivityWithOptions_reason(NSActivityOptions::UserInitiatedAllowingIdleSystemSleep, ns_string!("Tells Qualnexa that this computer is here"));
        // Until the app ends.
        std::mem::forget(activity);
    }
}

pub fn run() {
    let app = tauri::Builder::default();
    #[cfg(not(target_os = "macos"))]
    let app = app.plugin(tauri_plugin_dialog::init());
    app
        // Two Agents would be the same computer twice. Opening it again shows its window.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show_window(app)))
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![get_state, retry_engine, connect, cancel_connect, open_qualnexa, quit])
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event
                && is_allowed(window.app_handle())
            {
                api.prevent_close();
                hide_window(window.app_handle());
            }
        })
        .setup(|app| {
            stay_awake();
            #[cfg(not(target_os = "linux"))]
            tray::add(app.handle())?;
            let paths = app.path();
            let settings = paths.app_config_dir()?;
            let engine = paths.resource_dir()?.join("qualnexa-engine");

            // For development: another Qualnexa, and a credential that is not kept in the system.
            let server = std::env::var("QUALNEXA_URL").unwrap_or_else(|_| cloud::PUBLISHED.into());
            let vault: Box<dyn Vault> = match std::env::var("QUALNEXA_AGENT_VAULT").as_deref() {
                Ok("memory") => Box::new(MemoryVault::default()),
                _ => Box::new(SystemVault::new(&app.config().identifier)),
            };

            let (window, chooser) = (app.handle().clone(), app.handle().clone());
            let linked: Arc<Mutex<Option<Arc<Link>>>> = Arc::default();
            let health = linked.clone();
            let agent = Agent::new(
                engine,
                &settings,
                paths.app_log_dir()?.join("engine.log"),
                move |state| {
                    if let Some(link) = &*health.lock().expect("no one panics with it") {
                        link.engine(health_of(state));
                    }
                    let _ = window.emit("agent", state);
                },
                move |id| choose_folder(&chooser, id),
            );
            app.manage(agent.clone());

            let (window, browser, worker) = (app.handle().clone(), app.handle().clone(), agent.clone());
            let asking = AtomicBool::new(false);
            let link = Arc::new(Link::start(
                Cloud::new(&server)?,
                Device::open(&settings.join("device.json"))?,
                vault,
                move |shown| {
                    let _ = window.emit("cloud", shown);
                    // Without its window, nobody would know that it has to be connected again.
                    if shown.connection == Connection::Revoked {
                        show_window(&window);
                    }
                    let just_allowed = asking.swap(shown.connection == Connection::Pairing, Ordering::SeqCst) && shown.connection == Connection::Online;
                    if just_allowed {
                        let app = window.clone();
                        thread::spawn(move || {
                            thread::sleep(SEEN);
                            if is_allowed(&app) {
                                hide_window(&app);
                            }
                        });
                    }
                },
                move |address| browser.opener().open_url(address, None::<&str>).map_err(|error| error.to_string()),
                move |server, credential| worker.allow(server, credential),
            ));
            app.manage(link.clone());
            *linked.lock().expect("no one panics with it") = Some(link);
            // The window does not wait for it.
            thread::spawn(move || agent.start());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("the window could not be created")
        .run(|app, event| match event {
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } => show_window(app),
            // `qualnexa://connect`, the button of the web. Whatever else the address says is not
            // read: anyone can write one, and it only opens the page where someone has to press Allow.
            #[cfg(target_os = "macos")]
            RunEvent::Opened { .. } => {
                show_window(app);
                if let Some(link) = app.try_state::<Arc<Link>>() {
                    link.connect();
                }
            }
            RunEvent::Exit => {
                // First the engine, that tells how its run ended; then this computer leaves.
                app.state::<Arc<Agent>>().end();
                app.state::<Arc<Link>>().stop();
            }
            _ => {}
        });
}
