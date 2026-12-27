//! Where the credential is kept: Keychain on macOS, Credential Manager on
//! Windows, Secret Service (GNOME Keyring, KWallet) on Linux.
use std::sync::Mutex;

use crate::device::Credential;

pub trait Vault: Send {
    /// `server` is the address it is for: one of another server is another one.
    fn read(&self, server: &str) -> Result<Option<Credential>, String>;
    fn save(&self, server: &str, credential: &Credential) -> Result<(), String>;
    fn delete(&self, server: &str) -> Result<(), String>;
}

pub struct SystemVault {
    service: String,
}

impl SystemVault {
    pub fn new(service: &str) -> Self {
        Self { service: service.into() }
    }

    fn entry(&self, server: &str) -> Result<keyring::Entry, String> {
        keyring::Entry::new(&self.service, server).map_err(|error| error.to_string())
    }
}

impl Vault for SystemVault {
    fn read(&self, server: &str) -> Result<Option<Credential>, String> {
        match self.entry(server)?.get_password() {
            Ok(text) => Ok(Some(Credential::from_vault(text))),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(error.to_string()),
        }
    }

    fn save(&self, server: &str, credential: &Credential) -> Result<(), String> {
        self.entry(server)?.set_password(credential.reveal()).map_err(|error| error.to_string())
    }

    fn delete(&self, server: &str) -> Result<(), String> {
        match self.entry(server)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    }
}

/// Forgets it when the Agent ends. Never a file: where the system has nothing
/// safe, the Agent is allowed again each time.
#[derive(Default)]
pub struct MemoryVault(Mutex<Option<(String, Credential)>>);

impl Vault for MemoryVault {
    fn read(&self, server: &str) -> Result<Option<Credential>, String> {
        let kept = self.0.lock().expect("no one panics with it");
        Ok(kept.as_ref().filter(|(of, _)| of == server).map(|(_, credential)| credential.clone()))
    }

    fn save(&self, server: &str, credential: &Credential) -> Result<(), String> {
        *self.0.lock().expect("no one panics with it") = Some((server.into(), credential.clone()));
        Ok(())
    }

    fn delete(&self, _server: &str) -> Result<(), String> {
        self.0.lock().expect("no one panics with it").take();
        Ok(())
    }
}
