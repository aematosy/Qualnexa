//! The messages between the Agent and the engine. See `agent/IPC.md`.
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::SystemTime;

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// The one of `backend/src/runner/ipc-protocol.ts`.
pub const PROTOCOL: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub protocol_version: u32,
    pub message_id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub timestamp: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reply_to: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub payload: Option<Value>,
}

impl Message {
    pub fn new(kind: &str, payload: Option<Value>) -> Self {
        static NEXT: AtomicU64 = AtomicU64::new(1);
        Self {
            protocol_version: PROTOCOL,
            message_id: format!("agent-{}", NEXT.fetch_add(1, Ordering::Relaxed)),
            kind: kind.into(),
            timestamp: humantime::format_rfc3339_millis(SystemTime::now()).to_string(),
            reply_to: None,
            payload,
        }
    }

    /// A text of the payload.
    pub fn text(&self, name: &str) -> Option<&str> {
        self.payload.as_ref()?.get(name)?.as_str()
    }
}

/// What was found in a folder, as the engine tells it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Project {
    pub name: String,
    pub path: String,
    pub frameworks: Vec<Framework>,
    pub runtimes: Vec<Tool>,
    #[serde(rename = "buildTools")]
    pub build_tools: Vec<Tool>,
    pub tests: Tests,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Framework {
    pub id: String,
    pub name: String,
    pub version: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Tool {
    #[serde(rename = "type")]
    pub kind: String,
    pub version: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Tests {
    pub total: u64,
    pub groups: Vec<Group>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Group {
    pub framework: String,
    pub container: String,
    pub containers: u64,
    pub test: String,
    pub tests: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineVersion {
    pub engine_version: String,
    pub node_version: String,
    pub os: String,
    pub arch: String,
}
