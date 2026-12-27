//! Which computer this is, and the credential with which it proves it.
use std::path::Path;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// Sent to Qualnexa. Nothing of a person, a folder or a project.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub device_id: String,
    pub name: String,
    pub platform: String,
    pub arch: String,
    pub agent_version: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Saved {
    version: u32,
    device_id: String,
}

impl Device {
    /// The identity is made the first time and does not change with the name of the computer.
    pub fn open(file: &Path) -> std::io::Result<Self> {
        let saved = std::fs::read(file).ok().and_then(|content| serde_json::from_slice::<Saved>(&content).ok());
        let device_id = match saved.filter(|saved| uuid::Uuid::parse_str(&saved.device_id).is_ok()) {
            Some(saved) => saved.device_id,
            None => {
                let device_id = uuid::Uuid::new_v4().to_string();
                crate::files::save(file, &serde_json::to_vec_pretty(&Saved { version: 1, device_id: device_id.clone() })?)?;
                device_id
            }
        };
        Ok(Self {
            device_id,
            // Only to show it. Many Linux have no name for people.
            name: name(&[whoami::devicename(), whoami::hostname()].into_iter().flatten().find(|name| !name.trim().is_empty()).unwrap_or_default()),
            // As the engine and the server call them.
            platform: match std::env::consts::OS { "macos" => "darwin", "windows" => "win32", other => other }.into(),
            arch: match std::env::consts::ARCH { "aarch64" => "arm64", "x86_64" => "x64", other => other }.into(),
            agent_version: env!("CARGO_PKG_VERSION").into(),
        })
    }
}

fn name(given: &str) -> String {
    let clean: String = given.chars().filter(|letter| !letter.is_control()).take(80).collect();
    if clean.trim().is_empty() { "Computer".into() } else { clean.trim().into() }
}

/// It is only shown to the vault and to the server that it is for.
#[derive(Clone, PartialEq)]
pub struct Credential(String);

impl std::fmt::Debug for Credential {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Credential(hidden)")
    }
}

impl Credential {
    /// Made here, so that it never travels in an address or in an answer.
    pub fn new() -> Result<Self, String> {
        let mut random = [0u8; 38];
        getrandom::fill(&mut random).map_err(|error| format!("The system gave no random numbers: {error}"))?;
        Ok(Self(format!("qnr_{}_{}", hex(&random[..6]), hex(&random[6..]))))
    }

    pub fn from_vault(text: String) -> Self {
        Self(text)
    }

    pub fn reveal(&self) -> &str {
        &self.0
    }

    /// The part that finds it, which is not secret.
    pub fn prefix(&self) -> &str {
        self.0.split('_').nth(1).unwrap_or_default()
    }

    pub fn hash(&self) -> String {
        hex(&Sha256::digest(self.0.as_bytes()))
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}
