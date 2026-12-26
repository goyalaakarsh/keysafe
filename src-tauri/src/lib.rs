mod scanner;

use scanner::{scan_workspace, upsert_env_key, ScanReport};

#[tauri::command]
fn scan_root(root: String) -> Result<ScanReport, String> {
    scan_workspace(&root)
}

#[tauri::command]
fn propagate_key(
    target_paths: Vec<String>,
    key: String,
    value: String,
) -> Result<Vec<String>, String> {
    let mut results = Vec::new();
    for p in target_paths {
        results.push(upsert_env_key(&p, &key, &value)?);
    }
    Ok(results)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![scan_root, propagate_key])
        .run(tauri::generate_context!())
        .expect("error while running Env Sentinel");
}
