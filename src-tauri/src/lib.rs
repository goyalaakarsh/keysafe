mod scanner;

use scanner::{
    export_audit_markdown, fix_hygiene, generate_example_template, scan_workspace, upsert_env_key,
    ScanReport,
};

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

#[tauri::command]
fn fix_file_hygiene(path: String) -> Result<String, String> {
    fix_hygiene(&path)
}

#[tauri::command]
fn make_example_template(source_path: String) -> Result<String, String> {
    generate_example_template(&source_path)
}

#[tauri::command]
fn export_audit(root: String) -> Result<String, String> {
    let report = scan_workspace(&root)?;
    Ok(export_audit_markdown(&report))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            scan_root,
            propagate_key,
            fix_file_hygiene,
            make_example_template,
            export_audit
        ])
        .run(tauri::generate_context!())
        .expect("error while running Env Sentinel");
}
