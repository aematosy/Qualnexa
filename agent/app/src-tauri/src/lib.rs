//! The Agent of Qualnexa: a window around the engine. It starts the engine, lets
//! the person choose a folder, and shows what the engine finds.
pub mod agent;
pub mod engine;
pub mod ipc;
pub mod roots;

use std::sync::Arc;
use std::thread;

use tauri::{AppHandle, Emitter, Manager, RunEvent};
use tauri_plugin_dialog::DialogExt;

use agent::{Agent, State};

type Shared<'a> = tauri::State<'a, Arc<Agent>>;

#[tauri::command]
fn get_state(agent: Shared) -> State {
    // The page was loaded, and it can speak to the app.
    eprintln!("Window ready.");
    agent.state()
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

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![get_state, select_folder, retry_engine])
        .setup(|app| {
            let paths = app.path();
            let engine = paths.resource_dir()?.join("qualnexa-engine");
            let handle = app.handle().clone();
            let agent = Agent::new(engine, &paths.app_config_dir()?, paths.app_log_dir()?.join("engine.log"), move |state| {
                let _ = handle.emit("state", state);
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
                app.state::<Arc<Agent>>().end();
            }
        });
}
