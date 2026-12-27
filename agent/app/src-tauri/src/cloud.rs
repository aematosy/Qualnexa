//! What the Agent asks Qualnexa. The Agent always calls; nothing calls it. See `agent/CLOUD.md`.
use std::time::{Duration, SystemTime};

use serde::Serialize;
use serde_json::{Value, json};
use ureq::tls::{RootCerts, TlsConfig};
use url::{Host, Url};

use crate::device::{Credential, Device};

/// The one of `backend/src/core/runners/protocol.ts`.
pub const PROTOCOL: u32 = 1;
pub const PUBLISHED: &str = "https://qualnexa.onrender.com";

/// A free server that was asleep takes about a minute to wake up.
const WAKE: Duration = Duration::from_secs(75);
const REQUEST: Duration = Duration::from_secs(30);
const GOODBYE: Duration = Duration::from_secs(2);

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum EngineStatus {
    Starting,
    Ready,
    Error,
}

#[derive(Debug, Clone, PartialEq)]
pub struct EngineHealth {
    pub status: EngineStatus,
    pub version: Option<String>,
}

#[derive(Debug, PartialEq)]
pub enum CloudError {
    /// The network, or a server that is starting, busy or updating: it is tried again.
    Unreachable(String),
    /// Qualnexa does not know this credential, or no longer.
    Unauthorized,
    /// Repeating it changes nothing.
    Refused(String),
}

#[derive(Debug, Clone, PartialEq)]
pub struct Pairing {
    pub id: String,
    /// What the browser opens. It has no credential.
    pub address: String,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum PairingState {
    Pending,
    Authorized,
    Denied,
    /// Or not known: the server started again.
    Expired,
}

pub struct Cloud {
    server: String,
    http: ureq::Agent,
}

impl Cloud {
    /// Only `https`, or this same computer while developing.
    pub fn new(server: &str) -> Result<Self, String> {
        let url = Url::parse(server).map_err(|_| "The address of Qualnexa is not valid.")?;
        let here = match url.host() {
            Some(Host::Ipv4(address)) => address.is_loopback(),
            Some(Host::Ipv6(address)) => address.is_loopback(),
            Some(Host::Domain(name)) => name == "localhost",
            None => false,
        };
        if url.scheme() != "https" && !(url.scheme() == "http" && here) {
            return Err("The address of Qualnexa must start with https://.".into());
        }
        let config = ureq::Agent::config_builder()
            .http_status_as_error(false)
            // The credential only goes to the address that was configured.
            .max_redirects(0)
            .max_redirects_will_error(false)
            .user_agent(concat!("qualnexa-agent/", env!("CARGO_PKG_VERSION")))
            // Also the certificates that a company installs in its computers.
            .tls_config(TlsConfig::builder().root_certs(RootCerts::PlatformVerifier).build())
            .build();
        Ok(Self { server: url.origin().ascii_serialization(), http: config.into() })
    }

    pub fn server(&self) -> &str {
        &self.server
    }

    fn post(&self, path: &str, credential: Option<&Credential>, body: &impl Serialize, limit: Duration) -> Result<Value, CloudError> {
        let mut request = self.http.post(format!("{}/api/runner/v1{path}", self.server)).config().timeout_global(Some(limit)).build();
        if let Some(credential) = credential {
            request = request.header("Authorization", format!("Bearer {}", credential.reveal()));
        }
        let mut response = request.send_json(body).map_err(|error| CloudError::Unreachable(format!("Qualnexa cannot be reached: {error}.")))?;
        let status = response.status().as_u16();
        let answer: Value = response.body_mut().with_config().limit(100_000).read_json().unwrap_or_default();
        if (200..300).contains(&status) && answer.is_object() {
            return Ok(answer);
        }
        let message = answer["message"].as_str().map_or_else(|| format!("Qualnexa answered {status}."), |text| text.chars().take(300).collect());
        Err(match (status, answer["code"].as_str()) {
            // Said by Qualnexa itself, not by a proxy in between.
            (401, Some("unknown_computer")) => CloudError::Unauthorized,
            (404, Some("unknown_pairing")) => CloudError::Unauthorized,
            (400 | 403 | 426, Some(_)) => CloudError::Refused(message),
            _ => CloudError::Unreachable(message),
        })
    }

    /// Asks to be connected. Only the hash of the credential is sent.
    /// `request`: what the page that asked finds it by.
    pub fn ask(&self, device: &Device, engine: Option<&str>, credential: &Credential, request: Option<&str>) -> Result<Pairing, CloudError> {
        let mut body = json!(device);
        body["engineVersion"] = json!(engine);
        body["prefix"] = json!(credential.prefix());
        body["hash"] = json!(credential.hash());
        body["request"] = json!(request);
        without_nulls(&mut body);
        let answer = self.post("/pairings", None, &body, WAKE)?;
        let id = answer["id"].as_str().filter(|id| id.len() >= 20 && id.chars().all(|letter| letter.is_ascii_alphanumeric() || "-_".contains(letter)));
        let id = id.ok_or_else(|| CloudError::Refused("Qualnexa answered something that is not understood.".into()))?;
        // After the #: the browser does not send it to any server.
        Ok(Pairing { id: id.into(), address: format!("{}/#/pair/{id}", self.server) })
    }

    pub fn state(&self, pairing: &Pairing, credential: &Credential) -> Result<PairingState, CloudError> {
        match self.post(&format!("/pairings/{}/status", pairing.id), Some(credential), &json!({}), REQUEST) {
            Ok(answer) => match answer["status"].as_str() {
                Some("PENDING") => Ok(PairingState::Pending),
                Some("AUTHORIZED") => Ok(PairingState::Authorized),
                Some("DENIED") => Ok(PairingState::Denied),
                _ => Ok(PairingState::Expired),
            },
            Err(CloudError::Unauthorized) => Ok(PairingState::Expired),
            Err(error) => Err(error),
        }
    }

    pub fn cancel(&self, pairing: &Pairing, credential: &Credential) {
        let _ = self.post(&format!("/pairings/{}/cancel", pairing.id), Some(credential), &json!({}), GOODBYE);
    }

    /// Says that the Agent is here and how its engine is. Returns when to say it again.
    pub fn heartbeat(&self, device: &Device, engine: &EngineHealth, credential: &Credential) -> Result<Duration, CloudError> {
        let mut body = json!(device);
        body["engineVersion"] = json!(engine.version);
        body["engine"] = json!(engine.status);
        body["protocol"] = json!(PROTOCOL);
        body["at"] = json!(humantime::format_rfc3339_millis(SystemTime::now()).to_string());
        without_nulls(&mut body);
        let answer = self.post("/heartbeat", Some(credential), &body, REQUEST)?;
        Ok(Duration::from_millis(answer["nextMs"].as_u64().unwrap_or(20_000).clamp(1_000, 60_000)))
    }

    /// It is being closed. Without an answer, Qualnexa notices in a minute.
    pub fn goodbye(&self, credential: &Credential) {
        let _ = self.post("/goodbye", Some(credential), &json!({}), GOODBYE);
    }
}

fn without_nulls(body: &mut Value) {
    if let Some(fields) = body.as_object_mut() {
        fields.retain(|_, value| !value.is_null());
    }
}
