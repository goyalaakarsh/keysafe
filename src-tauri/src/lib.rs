mod scanner;
mod window_state;

use scanner::{
    export_audit_markdown, fix_hygiene, generate_example_template, scan_workspace, upsert_env_key,
    ScanReport,
};

async fn bg_res<T, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| format!("worker error: {e}"))?
}

#[tauri::command]
async fn scan_root(root: String) -> Result<ScanReport, String> {
    bg_res(move || scan_workspace(&root)).await
}

#[tauri::command]
async fn propagate_key(
    target_paths: Vec<String>,
    key: String,
    value: String,
) -> Result<Vec<String>, String> {
    bg_res(move || {
        let mut results = Vec::new();
        for p in target_paths {
            results.push(upsert_env_key(&p, &key, &value)?);
        }
        Ok(results)
    })
    .await
}

#[tauri::command]
async fn fix_file_hygiene(path: String) -> Result<String, String> {
    bg_res(move || fix_hygiene(&path)).await
}

#[tauri::command]
async fn make_example_template(source_path: String) -> Result<String, String> {
    bg_res(move || generate_example_template(&source_path)).await
}

#[tauri::command]
async fn export_audit(root: String) -> Result<String, String> {
    bg_res(move || {
        let report = scan_workspace(&root)?;
        Ok(export_audit_markdown(&report))
    })
    .await
}

#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    let mut cmd = std::process::Command::new("rundll32");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd.args(["url.dll,FileProtocolHandler", url.trim()])
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            window_state::init(app);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            open_url,
            scan_root,
            propagate_key,
            fix_file_hygiene,
            make_example_template,
            export_audit
        ])
        .run(tauri::generate_context!())
        .expect("error while running Env Sentinel");
}
