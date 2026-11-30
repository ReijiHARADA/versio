//! "アプリを初期化" (Settings → 保存場所). The command only leaves a marker and
//! restarts; the wipe runs at the next launch before any window or store opens,
//! so the closing process cannot write the library back afterwards.
//! The downloaded translation model (`models/`) is kept.

use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const MARKER: &str = ".reset-pending";
const KEEP: &[&str] = &["models"];

#[tauri::command]
pub fn reset_app_data(app: AppHandle) -> Result<(), String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    fs::write(dir.join(MARKER), b"").map_err(|e| e.to_string())?;
    app.state::<crate::plamo::PlamoState>().stop();
    app.restart()
}

/// Called at startup with the bundle identifier, before the Tauri builder runs.
pub fn apply_pending(identifier: &str) {
    let Some(home) = std::env::var_os("HOME") else {
        return;
    };
    let library = PathBuf::from(home).join("Library");
    let data = library.join("Application Support").join(identifier);
    if !data.join(MARKER).exists() {
        return;
    }
    wipe_except(&data, KEEP);
    // WebView storage (localStorage / IndexedDB) and caches.
    for parent in ["WebKit", "Caches", "HTTPStorages"] {
        let _ = fs::remove_dir_all(library.join(parent).join(identifier));
    }
    let _ = fs::remove_file(data.join(MARKER));
    eprintln!("[app_reset] app data reset");
}

fn wipe_except(dir: &Path, keep: &[&str]) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name == MARKER || keep.contains(&name.as_ref()) {
            continue;
        }
        let path = entry.path();
        let result = if path.is_dir() && !path.is_symlink() {
            fs::remove_dir_all(&path)
        } else {
            fs::remove_file(&path)
        };
        if let Err(e) = result {
            eprintln!("[app_reset] failed to remove {}: {e}", path.display());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wipe_keeps_models_and_marker() {
        let root = std::env::temp_dir().join(format!("versio-reset-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("papers/p1")).unwrap();
        fs::create_dir_all(root.join("models")).unwrap();
        fs::write(root.join("models/m.gguf"), b"m").unwrap();
        fs::write(root.join("library.sqlite"), b"x").unwrap();
        fs::write(root.join(MARKER), b"").unwrap();
        wipe_except(&root, KEEP);
        assert!(root.join("models/m.gguf").exists());
        assert!(root.join(MARKER).exists());
        assert!(!root.join("papers").exists());
        assert!(!root.join("library.sqlite").exists());
        fs::remove_dir_all(&root).unwrap();
    }
}
