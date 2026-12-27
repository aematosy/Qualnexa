//! The folder that the person chose in the window of the system.
use std::path::Path;

/// Its real path, without links nor `..`, when it can be the folder of a project.
/// The engine checks it again, and what is inside.
pub fn check(chosen: &Path) -> Result<String, String> {
    let path = dunce::canonicalize(chosen).map_err(|_| "That folder does not exist or cannot be read.")?;
    if !path.is_dir() {
        return Err("That is not a folder.".into());
    }
    if path.parent().is_none() {
        return Err("Choose the folder of a project, not the whole disk.".into());
    }
    if std::env::home_dir().and_then(|home| dunce::canonicalize(home).ok()).is_some_and(|home| home.starts_with(&path)) {
        return Err("Choose the folder of a project, not the one of all your files.".into());
    }
    path.into_os_string().into_string().map_err(|_| "The name of that folder has characters that cannot be read.".into())
}

#[cfg(test)]
mod tests {
    use super::check;

    #[test]
    fn only_a_real_folder_of_a_project_is_accepted() {
        let base = tempfile::tempdir().unwrap();
        let real = dunce::canonicalize(base.path()).unwrap();
        let shop = real.join("shop");
        std::fs::create_dir(&shop).unwrap();
        std::fs::write(shop.join("package.json"), "{}").unwrap();
        assert_eq!(check(&shop.join("..").join("shop")).unwrap(), shop.to_str().unwrap());
        assert!(check(&real.join("nowhere")).unwrap_err().contains("does not exist"));
        assert!(check(&shop.join("package.json")).unwrap_err().contains("not a folder"));
        assert!(check(real.ancestors().last().unwrap()).unwrap_err().contains("whole disk"));
        assert!(check(&std::env::home_dir().unwrap()).unwrap_err().contains("all your files"));
    }
}
