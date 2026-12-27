fn main() {
    // Only these can be asked for from the window.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["get_state", "select_folder", "retry_engine", "connect", "cancel_connect"]),
    ))
    .expect("the app could not be prepared");
}
