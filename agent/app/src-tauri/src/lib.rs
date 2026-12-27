//! The Agent of Qualnexa: a window around the engine. It starts the engine, lets
//! the person choose a folder, shows what the engine finds, and tells Qualnexa
//! that this computer is here once someone allowed it.
pub mod agent;
pub mod cloud;
pub mod connection;
pub mod device;
pub mod engine;
mod files;
pub mod ipc;
pub mod roots;
pub mod vault;

use std::sync::Arc;
use std::thread;

use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager, RunEvent};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use agent::{Agent, EngineState, State};
use cloud::{Cloud, EngineHealth, EngineStatus};
use connection::Link;
use device::Device;
use vault::{MemoryVault, SystemVault, Vault};

type Shared<'a> = tauri::State<'a, Arc<Agent>>;
type Linked<'a> = tauri::State<'a, Arc<Link>>;

#[tauri::command]
fn get_state(agent: Shared, link: Linked) -> Value {
    // The page was loaded, and it can speak to the app.
    eprintln!("Window ready.");
    json!({ "agent": agent.state(), "cloud": link.shown() })
}

/// Opens the window of the system. The page gives no path and receives none that was not authorised.
#[tauri::command]
fn select_folder(app: AppHandle, agent: Shared) {
    let agent = agent.inner().clone();
    let window = app.get_webview_window("main");
    let mut dialog = app.dialog().file().set_title("Choose the folder of your tests");
    if let Some(window) = &window {
        dialog = dialog.set_parent(window);
    }
    dialog.pick_folder(move |folder| {
        thread::spawn(move || agent.chosen(folder.and_then(|folder| folder.into_path().ok())));
    });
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
    tauri::Builder::default()
        // Two Agents would be the same computer twice.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![get_state, select_folder, retry_engine, connect, cancel_connect])
        .setup(|app| {
            stay_awake();
            let paths = app.path();
            let settings = paths.app_config_dir()?;
            let engine = paths.resource_dir()?.join("qualnexa-engine");

            // For development: another Qualnexa, and a credential that is not kept in the system.
            let server = std::env::var("QUALNEXA_URL").unwrap_or_else(|_| cloud::PUBLISHED.into());
            let vault: Box<dyn Vault> = match std::env::var("QUALNEXA_AGENT_VAULT").as_deref() {
                Ok("memory") => Box::new(MemoryVault::default()),
                _ => Box::new(SystemVault::new(&app.config().identifier)),
            };
            let (window, browser) = (app.handle().clone(), app.handle().clone());
            let link = Arc::new(Link::start(
                Cloud::new(&server)?,
                Device::open(&settings.join("device.json"))?,
                vault,
                move |shown| {
                    let _ = window.emit("cloud", shown);
                },
                move |address| browser.opener().open_url(address, None::<&str>).map_err(|error| error.to_string()),
            ));
            app.manage(link.clone());

            let handle = app.handle().clone();
            let agent = Agent::new(engine, &settings, paths.app_log_dir()?.join("engine.log"), move |state| {
                link.engine(health_of(state));
                let _ = handle.emit("agent", state);
            });
            app.manage(agent.clone());
            // The window does not wait for it.
            thread::spawn(move || agent.start());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("the window could not be created")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                app.state::<Arc<Link>>().stop();
                app.state::<Arc<Agent>>().end();
            }
        });
}
