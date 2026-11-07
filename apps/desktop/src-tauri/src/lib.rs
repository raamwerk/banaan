//! Banaan desktop shell. Deliberately minimal: it hosts the bundled web client and exposes no
//! custom commands or plugins (SECURITY.md §8). All cryptography runs in the web client.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running Banaan");
}
