//! Files of the settings of the Agent. None of them has a secret.
use std::fs;
use std::io::Write;
use std::path::Path;

/// Complete or not at all, and only for its owner.
pub fn save(file: &Path, content: &[u8]) -> std::io::Result<()> {
    if let Some(folder) = file.parent() {
        fs::create_dir_all(folder)?;
    }
    let temporary = file.with_extension("new");
    let mut options = fs::OpenOptions::new();
    options.create(true).write(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut open = options.open(&temporary)?;
    open.write_all(content)?;
    open.sync_all()?;
    fs::rename(temporary, file)
}
