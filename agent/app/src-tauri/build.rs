fn main() {
    // Only these can be asked for from the window.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["get_state", "retry_engine", "connect", "cancel_connect", "open_qualnexa", "quit"]),
    ))
    .expect("the app could not be prepared");
}
