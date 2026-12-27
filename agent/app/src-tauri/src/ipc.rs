//! The messages between the Agent and the engine. See `agent/IPC.md`.
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::SystemTime;

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// The one of `backend/src/runner/ipc-protocol.ts`.
pub const PROTOCOL: u32 = 2;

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

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineVersion {
    pub engine_version: String,
    pub node_version: String,
    pub os: String,
    pub arch: String,
}
