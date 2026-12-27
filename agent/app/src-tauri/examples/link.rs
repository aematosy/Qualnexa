//! The connection of the Agent without its window, for `e2e/agent_pairing_e2e.mjs`:
//! the same code, the safe place of the system, and a browser that only says the address.
//!
//!   cargo run --example link -- <server> <settings folder> <name in the safe place>
//!
//! Each state is a line of JSON. Orders, one per line: connect, cancel, engine-ready, engine-error, stop.
use std::path::Path;

use qualnexa_agent::cloud::{Cloud, EngineHealth, EngineStatus};
use qualnexa_agent::connection::Link;
use qualnexa_agent::device::Device;
use qualnexa_agent::vault::SystemVault;

fn main() {
    let given: Vec<String> = std::env::args().skip(1).collect();
    let [server, settings, vault] = given.as_slice() else { panic!("link <server> <settings folder> <name in the safe place>") };
    let link = Link::start(
        Cloud::new(server).unwrap(),
        Device::open(&Path::new(settings).join("device.json")).unwrap(),
        Box::new(SystemVault::new(vault)),
        |shown| println!("{}", serde_json::to_string(shown).unwrap()),
        |address| {
            println!("{}", serde_json::json!({ "opened": address }));
            Ok(())
        },
    );
    let ready = || EngineHealth { status: EngineStatus::Ready, version: Some("0.3.0".into()) };
    link.engine(ready());
    for order in std::io::stdin().lines().map_while(Result::ok) {
        match order.trim() {
            "connect" => link.connect(),
            "cancel" => link.cancel(),
            "engine-ready" => link.engine(ready()),
            "engine-error" => link.engine(EngineHealth { status: EngineStatus::Error, version: None }),
            "stop" => break,
            other => panic!("unknown order: {other}"),
        }
    }
    link.stop();
}
