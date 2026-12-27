//! The Agent without its window, for `e2e/`: the same code, the safe place of
//! the system, and a browser and a window to choose folders that only say what they are asked.
//!
//!   cargo run --example link -- <server> <settings folder> <name in the safe place> [folder of the engine]
//!
//! Each state is a line of JSON. Orders, one per line: connect, cancel, stop;
//! `choose <folder>`, the answer for the next request (nothing: the window is closed);
//! and, without an engine, engine-ready and engine-error, that say that there is one.
use std::path::Path;
use std::sync::{Arc, Mutex, OnceLock};

use qualnexa_agent::agent::{Agent, EngineState};
use qualnexa_agent::cloud::{Cloud, EngineHealth, EngineStatus};
use qualnexa_agent::connection::Link;
use qualnexa_agent::device::Device;
use qualnexa_agent::vault::SystemVault;
use serde_json::json;

fn main() {
    let given: Vec<String> = std::env::args().skip(1).collect();
    let (server, settings, vault, engine) = match given.as_slice() {
        [server, settings, vault] => (server, Path::new(settings), vault, None),
        [server, settings, vault, engine] => (server, Path::new(settings), vault, Some(engine)),
        _ => panic!("link <server> <settings folder> <name in the safe place> [folder of the engine]"),
    };
    let link: Arc<OnceLock<Link>> = Arc::default();
    let asked: Arc<Mutex<Option<String>>> = Arc::default();
    let agent = engine.map(|engine| {
        let (link, asked) = (link.clone(), asked.clone());
        Agent::new(
            engine.into(),
            settings,
            settings.join("engine.log"),
            move |state| {
                println!("{}", json!({ "engine": state.engine, "work": state.work }));
                if let (Some(link), EngineState::Ready { version }) = (link.get(), &state.engine) {
                    link.engine(EngineHealth { status: EngineStatus::Ready, version: Some(version.engine_version.clone()) });
                } else if let (Some(link), EngineState::Failed { .. }) = (link.get(), &state.engine) {
                    link.engine(EngineHealth { status: EngineStatus::Error, version: None });
                }
            },
            move |id| {
                *asked.lock().unwrap() = Some(id);
                println!("{}", json!({ "folder": "needed" }));
            },
            || {},
        )
    });

    let worker = agent.clone();
    let started = Link::start(
        Cloud::new(server).unwrap(),
        Device::open(&settings.join("device.json")).unwrap(),
        Box::new(SystemVault::new(vault)),
        |shown| println!("{}", serde_json::to_string(shown).unwrap()),
        |address| {
            println!("{}", json!({ "opened": address }));
            Ok(())
        },
        move |server, credential| {
            if let Some(agent) = &worker {
                agent.allow(server, credential);
            }
        },
    );
    let link = link.get_or_init(|| started);
    let ready = || EngineHealth { status: EngineStatus::Ready, version: Some("0.3.0".into()) };
    let start = |agent: &Arc<Agent>| {
        agent.start();
        println!("{}", json!({ "engineId": agent.engine_id() }));
    };
    match &agent {
        Some(agent) => start(agent),
        None => link.engine(ready()),
    }
    for order in std::io::stdin().lines().map_while(Result::ok) {
        match order.trim().split_once(' ').unwrap_or((order.trim(), "")) {
            ("connect", "") => link.connect(),
            ("connect", request) => link.connect_from(request.into()),
            ("cancel", _) => link.cancel(),
            ("engine-ready", _) => link.engine(ready()),
            ("engine-error", _) => link.engine(EngineHealth { status: EngineStatus::Error, version: None }),
            ("retry", _) => start(agent.as_ref().unwrap()),
            ("choose", folder) => {
                let id = asked.lock().unwrap().take().expect("nobody asked for a folder");
                agent.as_ref().unwrap().chosen(&id, (!folder.is_empty()).then(|| folder.into()));
            }
            ("stop", _) => break,
            (other, _) => panic!("unknown order: {other}"),
        }
    }
    if let Some(agent) = &agent {
        agent.end();
    }
    link.stop();
}
