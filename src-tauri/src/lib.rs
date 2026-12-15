use std::fs;
use std::path::{Path, PathBuf};
use tauri::Manager;

// ── Settings file ────
// Rust only does what the webview can't: here, keeping settings.json in the app config folder.
// The frontend owns the schema and sanitises whatever it reads back.

fn settings_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Couldn't find the settings folder: {e}"))?;
    Ok(dir.join("settings.json"))
}

// Write to a temp file then rename, so a crash mid-write never leaves half a file
fn write_atomic(path: &Path, contents: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Couldn't create the settings folder: {e}"))?;
    }
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, contents).map_err(|e| format!("Couldn't save settings: {e}"))?;
    fs::rename(&tmp, path).map_err(|e| format!("Couldn't save settings: {e}"))
}

#[tauri::command]
fn load_settings(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = settings_path(&app)?;
    match fs::read_to_string(&path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Couldn't read settings: {e}")),
    }
}

#[tauri::command]
fn save_settings(app: tauri::AppHandle, json: String) -> Result<(), String> {
    // Refuse anything that isn't JSON or is unreasonably big
    if json.len() > 64 * 1024 || serde_json::from_str::<serde_json::Value>(&json).is_err() {
        return Err("Those settings don't look right, so they weren't saved.".into());
    }
    write_atomic(&settings_path(&app)?, &json)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .invoke_handler(tauri::generate_handler![load_settings, save_settings])
        .run(tauri::generate_context!())
        .expect("error while running Master Baiter");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn atomic_write_replaces_file() {
        let dir = std::env::temp_dir().join("master-baiter-test");
        let path = dir.join("settings.json");
        write_atomic(&path, "{\"a\":1}").unwrap();
        write_atomic(&path, "{\"a\":2}").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "{\"a\":2}");
        assert!(!path.with_extension("json.tmp").exists());
        let _ = fs::remove_dir_all(dir);
    }
}
