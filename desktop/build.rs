fn main() {
    let app = tauri_build::AppManifest::new().commands(&[
        "hermes",
        "language",
        "preview",
        "setup_project",
        "android_port",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(app)).unwrap()
}
