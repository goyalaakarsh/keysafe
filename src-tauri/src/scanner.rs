use rayon::prelude::*;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
#[cfg(windows)]
use std::os::windows::process::CommandExt;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn silent_cmd(prog: &str) -> Command {
    let mut c = Command::new(prog);
    #[cfg(windows)]
    c.creation_flags(CREATE_NO_WINDOW);
    c
}
use std::sync::OnceLock;
use walkdir::{DirEntry, WalkDir};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnvEntry {
    pub key: String,
    pub value: String,
    pub masked: String,
    pub line_no: usize,
    pub is_empty: bool,
    pub secret_kind: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HygieneIssue {
    pub line_no: usize,
    pub key: String,
    pub kind: String,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnvFileReport {
    pub path: String,
    pub file_name: String,
    pub repo_name: String,
    pub repo_root: String,
    pub is_example: bool,
    pub is_git_repo: bool,
    pub is_gitignored: bool,
    pub entries: Vec<EnvEntry>,
    pub secret_count: usize,
    pub empty_count: usize,
    pub hygiene_issues: Vec<HygieneIssue>,
    pub missing_from_example: Vec<String>,
    pub extra_not_in_example: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CrossRepoKey {
    pub key: String,
    pub occurrences: usize,
    pub repos: Vec<String>,
    pub files: Vec<String>,
    pub has_value_drift: bool,
    pub distinct_values: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct SecretAlert {
    pub repo_name: String,
    pub file_name: String,
    pub path: String,
    pub key: String,
    pub line_no: usize,
    pub secret_kind: String,
    pub masked: String,
    pub unignored_leak_risk: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct ScanReport {
    pub root: String,
    pub files: Vec<EnvFileReport>,
    pub cross_repo_keys: Vec<CrossRepoKey>,
    pub alerts: Vec<SecretAlert>,
    pub total_files: usize,
    pub total_repos: usize,
    pub total_drift_issues: usize,
    pub total_alerts: usize,
    pub unignored_files: usize,
}

fn should_skip_dir(entry: &DirEntry) -> bool {
    if !entry.file_type().is_dir() {
        return false;
    }
    let name = entry.file_name().to_string_lossy();
    matches!(
        name.as_ref(),
        "node_modules"
            | "target"
            | ".git"
            | "dist"
            | "build"
            | ".next"
            | ".turbo"
            | ".venv"
            | "venv"
            | "__pycache__"
            | "built-apps"
            | ".pnpm-store"
    )
}

fn is_env_file(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
        return false;
    };
    if name == ".env" {
        return true;
    }
    if let Some(rest) = name.strip_prefix(".env.") {
        // Skip code/type files like .env.d.ts or backup editors
        return !rest.is_empty()
            && !rest.ends_with(".ts")
            && !rest.ends_with(".js")
            && !rest.ends_with(".json");
    }
    false
}

fn is_example_name(name: &str) -> bool {
    let l = name.to_lowercase();
    l.contains("example") || l.contains("sample") || l.contains("template")
}

pub fn scan_workspace(root_str: &str) -> Result<ScanReport, String> {
    let root = PathBuf::from(root_str.trim());
    if !root.exists() {
        return Err(format!("Folder does not exist: {}", root.display()));
    }

    let env_paths: Vec<PathBuf> = WalkDir::new(&root)
        .max_depth(6)
        .into_iter()
        .filter_entry(|e| !should_skip_dir(e))
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_file() && is_env_file(e.path()))
        .map(|e| e.into_path())
        .collect();

    let mut files: Vec<EnvFileReport> = env_paths
        .par_iter()
        .map(|p| inspect_env_file(p, &root))
        .collect();

    files.sort_by(|a, b| {
        a.repo_name
            .to_lowercase()
            .cmp(&b.repo_name.to_lowercase())
            .then_with(|| a.file_name.cmp(&b.file_name))
    });

    // Compute per-repo drift against .env.example (if present)
    let mut example_keys_by_repo: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    for f in &files {
        if f.is_example {
            let set = example_keys_by_repo
                .entry(f.repo_root.clone())
                .or_default();
            for e in &f.entries {
                set.insert(e.key.clone());
            }
        }
    }

    let mut total_drift_issues = 0usize;
    let mut unignored_files = 0usize;
    let mut repos_seen = BTreeSet::new();
    let mut alerts = Vec::new();
    let mut cross_map: BTreeMap<String, (BTreeSet<String>, Vec<String>, BTreeSet<String>)> =
        BTreeMap::new();

    for f in &mut files {
        repos_seen.insert(f.repo_root.clone());
        if !f.is_example && f.is_git_repo && !f.is_gitignored {
            unignored_files += 1;
        }
        if !f.is_example {
            if let Some(ex_keys) = example_keys_by_repo.get(&f.repo_root) {
                let present: BTreeSet<String> = f.entries.iter().map(|e| e.key.clone()).collect();
                f.missing_from_example = ex_keys.difference(&present).cloned().collect();
                f.extra_not_in_example = present.difference(ex_keys).cloned().collect();
                total_drift_issues +=
                    f.missing_from_example.len() + f.extra_not_in_example.len();
            }
        }

        for e in &f.entries {
            if let Some(kind) = &e.secret_kind {
                alerts.push(SecretAlert {
                    repo_name: f.repo_name.clone(),
                    file_name: f.file_name.clone(),
                    path: f.path.clone(),
                    key: e.key.clone(),
                    line_no: e.line_no,
                    secret_kind: kind.clone(),
                    masked: e.masked.clone(),
                    unignored_leak_risk: !f.is_example && f.is_git_repo && !f.is_gitignored,
                });
            }
            if !f.is_example {
                let entry = cross_map
                    .entry(e.key.clone())
                    .or_insert_with(|| (BTreeSet::new(), Vec::new(), BTreeSet::new()));
                entry.0.insert(f.repo_name.clone());
                entry.1.push(format!("{}/{}", f.repo_name, f.file_name));
                entry.2.insert(e.value.clone());
            }
        }
    }

    let mut cross_repo_keys: Vec<CrossRepoKey> = cross_map
        .into_iter()
        .map(|(key, (repos, files, values))| CrossRepoKey {
            key,
            occurrences: files.len(),
            repos: repos.into_iter().collect(),
            files,
            has_value_drift: values.len() > 1,
            distinct_values: values.len(),
        })
        .collect();

    cross_repo_keys.sort_by(|a, b| {
        b.has_value_drift
            .cmp(&a.has_value_drift)
            .then_with(|| b.occurrences.cmp(&a.occurrences))
            .then_with(|| a.key.cmp(&b.key))
    });

    Ok(ScanReport {
        root: root.to_string_lossy().into_owned(),
        total_files: files.len(),
        total_repos: repos_seen.len(),
        total_drift_issues,
        total_alerts: alerts.len(),
        unignored_files,
        files,
        cross_repo_keys,
        alerts,
    })
}

fn inspect_env_file(path: &Path, scan_root: &Path) -> EnvFileReport {
    let file_name = path
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let dir = path.parent().unwrap_or(scan_root);
    let (repo_root, is_git_repo) = find_git_root(dir, scan_root);
    let repo_name = repo_root
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| repo_root.to_string_lossy().into_owned());
    let is_example = is_example_name(&file_name);
    let is_gitignored = if is_git_repo {
        check_gitignored(&repo_root, path)
    } else {
        true
    };

    let raw = fs::read_to_string(path).unwrap_or_default();
    let entries = parse_env_entries(&raw);
    let hygiene_issues = check_hygiene(&raw);
    let secret_count = entries.iter().filter(|e| e.secret_kind.is_some()).count();
    let empty_count = entries.iter().filter(|e| e.is_empty).count();

    EnvFileReport {
        path: path.to_string_lossy().into_owned(),
        file_name,
        repo_name,
        repo_root: repo_root.to_string_lossy().into_owned(),
        is_example,
        is_git_repo,
        is_gitignored,
        entries,
        secret_count,
        empty_count,
        hygiene_issues,
        missing_from_example: Vec::new(),
        extra_not_in_example: Vec::new(),
    }
}

fn find_git_root(start: &Path, stop: &Path) -> (PathBuf, bool) {
    let mut cur = start.to_path_buf();
    loop {
        if cur.join(".git").exists() {
            return (cur, true);
        }
        if cur == stop {
            break;
        }
        if !cur.pop() {
            break;
        }
    }
    (start.to_path_buf(), false)
}

fn check_gitignored(repo_root: &Path, file_path: &Path) -> bool {
    let rel = file_path.strip_prefix(repo_root).unwrap_or(file_path);
    silent_cmd("git")
        .arg("-C")
        .arg(repo_root)
        .args(["check-ignore", "-q"])
        .arg(rel)
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

pub fn parse_env_entries(raw: &str) -> Vec<EnvEntry> {
    let mut out = Vec::new();
    for (idx, line) in raw.lines().enumerate() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let body = trimmed.strip_prefix("export ").unwrap_or(trimmed).trim();
        let Some((k_raw, v_raw)) = body.split_once('=') else {
            continue;
        };
        let key = k_raw.trim().to_string();
        if key.is_empty() || !key.chars().all(|c| c.is_alphanumeric() || c == '_' || c == '.') {
            continue;
        }
        let val = strip_quotes_and_comment(v_raw.trim());
        let is_empty = val.is_empty();
        let secret_kind = detect_secret(&key, &val);
        let masked = mask_value(&val);

        out.push(EnvEntry {
            key,
            value: val,
            masked,
            line_no: idx + 1,
            is_empty,
            secret_kind,
        });
    }
    out
}

fn strip_quotes_and_comment(v: &str) -> String {
    if (v.starts_with('"') && v.ends_with('"') && v.len() >= 2)
        || (v.starts_with('\'') && v.ends_with('\'') && v.len() >= 2)
    {
        return v[1..v.len() - 1].to_string();
    }
    // Unquoted inline comment: whitespace followed by #
    if let Some(pos) = v.find(" #") {
        return v[..pos].trim().to_string();
    }
    v.to_string()
}

fn mask_value(val: &str) -> String {
    if val.is_empty() {
        return "(empty)".into();
    }
    let chars: Vec<char> = val.chars().collect();
    if chars.len() <= 8 {
        return "••••••".into();
    }
    let head: String = chars[..3].iter().collect();
    let tail: String = chars[chars.len() - 4..].iter().collect();
    format!("{head}••••{tail}")
}

fn detect_secret(key: &str, val: &str) -> Option<String> {
    if val.len() < 10 {
        return None;
    }
    let val_l = val.to_lowercase();
    if val_l.contains("your_")
        || val_l.contains("replace_")
        || val_l.contains("example")
        || val_l.contains("placeholder")
        || val_l.starts_with('<')
    {
        return None;
    }

    static RULES: OnceLock<Vec<(&'static str, Regex)>> = OnceLock::new();
    let rules = RULES.get_or_init(|| {
        vec![
            ("OpenAI Key", Regex::new(r"^sk-[A-Za-z0-9_-]{20,}$").unwrap()),
            ("Anthropic Key", Regex::new(r"^sk-ant-[A-Za-z0-9_-]{16,}$").unwrap()),
            ("AWS Access Key", Regex::new(r"^AKIA[0-9A-Z]{16}$").unwrap()),
            ("GitHub Token", Regex::new(r"^(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}$").unwrap()),
            ("GitHub PAT", Regex::new(r"^github_pat_[A-Za-z0-9_]{22,}$").unwrap()),
            ("Stripe Secret", Regex::new(r"^(sk|rk)_live_[A-Za-z0-9]{16,}$").unwrap()),
            ("Supabase Token", Regex::new(r"^sbp_[A-Za-z0-9]{20,}$").unwrap()),
            ("JWT Token", Regex::new(r"^eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.").unwrap()),
            ("Private Key", Regex::new(r"BEGIN [A-Z ]*PRIVATE KEY").unwrap()),
        ]
    });

    for (label, re) in rules {
        if re.is_match(val) {
            return Some((*label).to_string());
        }
    }

    let key_l = key.to_lowercase();
    let looks_sensitive = key_l.contains("secret")
        || key_l.contains("token")
        || key_l.contains("key")
        || key_l.contains("password")
        || key_l.contains("pwd");
    if looks_sensitive && val.len() >= 24 && shannon_entropy(val) >= 4.1 {
        return Some("High-Entropy Secret".into());
    }
    None
}

fn shannon_entropy(s: &str) -> f64 {
    let mut counts = BTreeMap::new();
    let len = s.chars().count() as f64;
    if len == 0.0 {
        return 0.0;
    }
    for c in s.chars() {
        *counts.entry(c).or_insert(0usize) += 1;
    }
    let mut ent = 0.0f64;
    for cnt in counts.values() {
        let p = *cnt as f64 / len;
        ent -= p * p.log2();
    }
    ent
}

/// Comment- and order-preserving .env writeback. Updates existing key in place or appends cleanly.
pub fn upsert_env_key(file_path: &str, key: &str, value: &str) -> Result<String, String> {
    let key = key.trim();
    if key.is_empty() {
        return Err("Key cannot be empty".into());
    }
    let path = Path::new(file_path);
    let existing = fs::read_to_string(path).unwrap_or_default();
    let formatted = if value.contains(' ') || value.contains('#') {
        format!("{key}=\"{value}\"")
    } else {
        format!("{key}={value}")
    };

    let mut replaced = false;
    let mut out_lines: Vec<String> = Vec::new();
    for line in existing.lines() {
        let trimmed = line.trim();
        let body = trimmed.strip_prefix("export ").unwrap_or(trimmed).trim();
        if let Some((k_raw, _)) = body.split_once('=') {
            if k_raw.trim() == key && !trimmed.starts_with('#') {
                let prefix = if trimmed.starts_with("export ") {
                    "export "
                } else {
                    ""
                };
                out_lines.push(format!("{prefix}{formatted}"));
                replaced = true;
                continue;
            }
        }
        out_lines.push(line.to_string());
    }

    if !replaced {
        out_lines.push(formatted);
    }

    let mut content = out_lines.join("\n");
    if !content.ends_with('\n') {
        content.push('\n');
    }
    if path.exists() {
        let bak = format!("{}.bak", path.display());
        let _ = fs::copy(path, &bak);
    }
    fs::write(path, content).map_err(|e| format!("write {}: {e}", path.display()))?;
    Ok(if replaced {
        format!("Updated {key} in {} (.bak saved)", path.display())
    } else {
        format!("Added {key} to {} (.bak saved)", path.display())
    })
}

/// dotenv-linter-style hygiene checks (duplicates, unquoted spaces, trailing whitespace, lowercase keys).
pub fn check_hygiene(raw: &str) -> Vec<HygieneIssue> {
    let mut issues = Vec::new();
    let mut seen = BTreeSet::new();
    for (idx, line) in raw.lines().enumerate() {
        let line_no = idx + 1;
        if line != line.trim_end() {
            issues.push(HygieneIssue {
                line_no,
                key: String::new(),
                kind: "TrailingWhitespace".into(),
                detail: "Line has trailing spaces or tabs".into(),
            });
        }
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let body = trimmed.strip_prefix("export ").unwrap_or(trimmed).trim();
        let Some((k_raw, v_raw)) = body.split_once('=') else {
            continue;
        };
        let key = k_raw.trim().to_string();
        if !seen.insert(key.clone()) {
            issues.push(HygieneIssue {
                line_no,
                key: key.clone(),
                kind: "DuplicatedKey".into(),
                detail: format!("Key '{key}' appears more than once"),
            });
        }
        if key.chars().any(|c| c.is_ascii_lowercase()) {
            issues.push(HygieneIssue {
                line_no,
                key: key.clone(),
                kind: "LowercaseKey".into(),
                detail: format!("Key '{key}' contains lowercase characters"),
            });
        }
        let v = v_raw.trim();
        let is_quoted = (v.starts_with('"') && v.ends_with('"'))
            || (v.starts_with('\'') && v.ends_with('\''));
        if !is_quoted && v.contains(' ') && !v.contains(" #") {
            issues.push(HygieneIssue {
                line_no,
                key: key.clone(),
                kind: "UnquotedSpace".into(),
                detail: "Value contains spaces without quotes".into(),
            });
        }
    }
    issues
}

/// Auto-fix safe hygiene issues (saves .bak first, strips trailing whitespace, quotes spaced values).
pub fn fix_hygiene(file_path: &str) -> Result<String, String> {
    let path = Path::new(file_path);
    let raw = fs::read_to_string(path).map_err(|e| e.to_string())?;
    let bak = format!("{}.bak", path.display());
    let _ = fs::copy(path, &bak);

    let mut fixed = 0usize;
    let mut out = Vec::new();
    for line in raw.lines() {
        let mut cur = line.trim_end().to_string();
        if cur.len() != line.len() {
            fixed += 1;
        }
        let trimmed = cur.trim();
        if !trimmed.is_empty() && !trimmed.starts_with('#') {
            let prefix = if trimmed.starts_with("export ") { "export " } else { "" };
            let body = trimmed.strip_prefix("export ").unwrap_or(trimmed).trim();
            if let Some((k_raw, v_raw)) = body.split_once('=') {
                let v = v_raw.trim();
                let is_quoted = (v.starts_with('"') && v.ends_with('"'))
                    || (v.starts_with('\'') && v.ends_with('\''));
                if !is_quoted && v.contains(' ') && !v.contains(" #") {
                    cur = format!("{prefix}{}=\"{v}\"", k_raw.trim());
                    fixed += 1;
                }
            }
        }
        out.push(cur);
    }
    let mut content = out.join("\n");
    if !content.ends_with('\n') {
        content.push('\n');
    }
    fs::write(path, content).map_err(|e| e.to_string())?;
    Ok(format!("Fixed {fixed} hygiene issue(s) in {} (.bak saved)", path.display()))
}

/// Generates a clean `.env.example` template with all values stripped safely.
pub fn generate_example_template(source_path: &str) -> Result<String, String> {
    let src = Path::new(source_path);
    let raw = fs::read_to_string(src).map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            out.push(line.to_string());
            continue;
        }
        let prefix = if trimmed.starts_with("export ") { "export " } else { "" };
        let body = trimmed.strip_prefix("export ").unwrap_or(trimmed).trim();
        if let Some((k_raw, _)) = body.split_once('=') {
            out.push(format!("{prefix}{}=\"\"", k_raw.trim()));
        } else {
            out.push(line.to_string());
        }
    }
    let mut content = out.join("\n");
    if !content.ends_with('\n') {
        content.push('\n');
    }
    Ok(content)
}

/// Safe Markdown audit summary (zero secret values included).
pub fn export_audit_markdown(report: &ScanReport) -> String {
    let mut md = format!(
        "# Env Sentinel Audit Report\n- Root: `{}`\n- Repos: **{}** | Files: **{}**\n- Drift vs `.env.example`: **{}**\n- Secrets detected: **{}** | Unignored files: **{}**\n\n",
        report.root, report.total_repos, report.total_files, report.total_drift_issues, report.total_alerts, report.unignored_files
    );
    if !report.alerts.is_empty() {
        md.push_str("## Secret Alerts (Masked)\n");
        for a in &report.alerts {
            md.push_str(&format!(
                "- `{}/{}` line {}: **{}** `{}` ({}){}\n",
                a.repo_name,
                a.file_name,
                a.line_no,
                a.key,
                a.masked,
                a.secret_kind,
                if a.unignored_leak_risk { " — **NOT GITIGNORED**" } else { "" }
            ));
        }
        md.push('\n');
    }
    md.push_str("## File Summary\n");
    for f in &report.files {
        md.push_str(&format!(
            "- `{}/{}`: {} keys, {} missing, {} extra, {} hygiene issues, gitignored=`{}`\n",
            f.repo_name,
            f.file_name,
            f.entries.len(),
            f.missing_from_example.len(),
            f.extra_not_in_example.len(),
            f.hygiene_issues.len(),
            f.is_gitignored
        ));
    }
    md
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parser_and_writeback_preserve_comments_and_detect_secrets() {
        let dir = std::env::temp_dir().join("env_sentinel_test");
        let _ = fs::create_dir_all(&dir);
        let f = dir.join(".env");
        fs::write(
            &f,
            "# App config\nPORT=3000\n# Keep comment\nAPI_KEY=sk-proj-1234567890abcdefghijklmnop\n",
        )
        .unwrap();

        let entries = parse_env_entries(&fs::read_to_string(&f).unwrap());
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[1].secret_kind.as_deref(), Some("OpenAI Key"));
        assert!(entries[1].masked.contains("••••"));

        upsert_env_key(&f.to_string_lossy(), "PORT", "8080").unwrap();
        upsert_env_key(&f.to_string_lossy(), "NEW_VAR", "hello world").unwrap();
        let after = fs::read_to_string(&f).unwrap();
        assert!(after.contains("# App config"));
        assert!(after.contains("# Keep comment"));
        assert!(after.contains("PORT=8080"));
        assert!(after.contains("NEW_VAR=\"hello world\""));
        assert!(PathBuf::from(format!("{}.bak", f.display())).exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
