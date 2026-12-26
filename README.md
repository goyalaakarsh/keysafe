# Keysafe

Cross-project `.env` drift detector, secret sentinel, and dotenv hygiene utility for Windows built with Tauri v2, Rust, and React.

## Highlights

- **Workspace-wide `.env` scanning**: Scans project roots in parallel with `rayon` and `walkdir` to surface missing keys, value drift, and secret exposure.
- **Secret masking by default**: Masks detected secret values (`pre••••abcd`) with an explicit reveal toggle and skips common placeholder strings.
- **Git leak detection**: Checks `.env` files with `git check-ignore -q` (silently via `CREATE_NO_WINDOW`) to flag files that are not properly ignored.
- **Hygiene auto-fix with `.bak` backups**: Detects trailing whitespace, duplicate keys, lowercase keys, and unquoted spaces with one-click auto-fix.
- **Templates and reports**: Generates clean `.env.example` templates and zero-secret Markdown audit reports.
- **Responsive UI**: All scanning and write commands run asynchronously via `spawn_blocking`. Bundled offline with `Instrument Sans` and `Geist Mono`.

## Tech Stack

- **Backend**: Rust, Tauri v2, `rayon`, `walkdir`, `regex`
- **Frontend**: React, TypeScript, Tailwind CSS v4, Vite

## Build from Source

```powershell
pnpm install
.\node_modules\.bin\vite.cmd build
cd src-tauri
cargo test --lib
cargo build --release --features tauri/custom-protocol
```

The release binary is output to `src-tauri/target/release/env-sentinel.exe` (around 4.0 MB).
