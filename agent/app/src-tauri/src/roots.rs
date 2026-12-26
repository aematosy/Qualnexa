//! The folders that the person authorised, always by choosing them in the window
//! of the system. Nothing else can add one.
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Root {
    /// The real path: without links nor `..`.
    pub path: PathBuf,
    pub allowed_at: String,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct Saved {
    version: u32,
    roots: Vec<Root>,
}

/// Kept in a file of the settings of the Agent. For now, only the last one chosen.
pub struct Roots {
    file: PathBuf,
    roots: Vec<Root>,
}

impl Roots {
    /// One that no longer exists, or that is now a link to another place, is no longer authorised.
    pub fn open(file: PathBuf) -> Self {
        let saved: Saved = fs::read(&file).ok().and_then(|content| serde_json::from_slice(&content).ok()).unwrap_or_default();
        let roots = saved.roots.into_iter().filter(|root| real_folder(&root.path).is_ok_and(|real| real == root.path)).collect();
        Self { file, roots }
    }

    pub fn current(&self) -> Option<&Root> {
        self.roots.last()
    }

    /// Authorises a folder that the person has just chosen. Returns its real path.
    pub fn allow(&mut self, chosen: &Path) -> Result<PathBuf, String> {
        let path = real_folder(chosen)?;
        if path.parent().is_none() {
            return Err("Choose the folder of a project, not the whole disk.".into());
        }
        if std::env::home_dir().and_then(|home| dunce::canonicalize(home).ok()).is_some_and(|home| home.starts_with(&path)) {
            return Err("Choose the folder of a project, not the one of all your files.".into());
        }
        if path.to_str().is_none() {
            return Err("The name of that folder has characters that cannot be read.".into());
        }
        let allowed_at = humantime::format_rfc3339_seconds(std::time::SystemTime::now()).to_string();
        self.roots = vec![Root { path: path.clone(), allowed_at }];
        self.save().map_err(|error| format!("The folder could not be saved: {error}"))?;
        Ok(path)
    }

    /// The authorised folder that has `path`, and its real path. Written with `..`, or a link that leaves, it has none.
    pub fn check(&self, path: &Path) -> Result<(PathBuf, PathBuf), String> {
        if !path.is_absolute() || path.components().any(|part| part == Component::ParentDir) {
            return Err("That path is not valid.".into());
        }
        let real = real_folder(path)?;
        let root = self.roots.iter().find(|root| real.starts_with(&root.path)).ok_or("That folder is not authorised.")?;
        Ok((root.path.clone(), real))
    }

    /// Complete or not at all, and only for its owner.
    fn save(&self) -> std::io::Result<()> {
        if let Some(folder) = self.file.parent() {
            fs::create_dir_all(folder)?;
        }
        let temporary = self.file.with_extension("new");
        let mut options = fs::OpenOptions::new();
        options.create(true).write(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&temporary)?;
        file.write_all(&serde_json::to_vec_pretty(&Saved { version: 1, roots: self.roots.clone() })?)?;
        file.sync_all()?;
        fs::rename(temporary, &self.file)
    }
}

fn real_folder(path: &Path) -> Result<PathBuf, String> {
    let real = dunce::canonicalize(path).map_err(|_| "That folder does not exist or cannot be read.")?;
    if !real.is_dir() {
        return Err("That is not a folder.".into());
    }
    Ok(real)
}
