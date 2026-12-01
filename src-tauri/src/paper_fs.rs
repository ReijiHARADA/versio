use serde::Deserialize;
use std::fs;
use std::path::{Component, Path, PathBuf};
use tauri::{AppHandle, Manager};

fn is_safe_relative(relative: &str) -> bool {
    if relative.is_empty() || relative.starts_with('/') || relative.contains('\\') {
        return false;
    }
    Path::new(relative)
        .components()
        .all(|component| matches!(component, Component::Normal(_)))
}

fn resolve(app: &AppHandle, relative: &str) -> Result<PathBuf, String> {
    if !is_safe_relative(relative) {
        return Err("無効なパスです".into());
    }
    let root = e2e_app_data_root(app)?;
    let path = root.join(relative);
    if !path.starts_with(&root) {
        return Err("無効なパスです".into());
    }
    Ok(path)
}

pub(crate) fn e2e_app_data_root(app: &AppHandle) -> Result<PathBuf, String> {
    if matches!(std::env::var("VERSIO_ACCEPTANCE"), Ok(v) if v == "1" || v.eq_ignore_ascii_case("true"))
    {
        if let Ok(path) = std::env::var("VERSIO_ACCEPTANCE_HOME") {
            let root = PathBuf::from(path);
            if root.is_absolute() {
                return Ok(root);
            }
        }
    }
    if matches!(std::env::var("VERSIO_UI_E2E"), Ok(v) if v == "1" || v.eq_ignore_ascii_case("true"))
    {
        if let Ok(path) = std::env::var("VERSIO_UI_E2E_HOME") {
            let root = PathBuf::from(path);
            if root.is_absolute() {
                return Ok(root);
            }
        }
    }
    app.path().app_data_dir().map_err(|e| e.to_string())
}

fn collect_files(root: &Path, dir: &Path, out: &mut Vec<String>) -> Result<(), String> {
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if path.is_dir() {
            collect_files(root, &path, out)?;
        } else if path.is_file() {
            if let Ok(rel) = path.strip_prefix(root) {
                out.push(rel.to_string_lossy().replace('\\', "/"));
            }
        }
    }
    Ok(())
}

/// Header that carries the app-relative path of a raw-body file command
/// (`encodeURIComponent` on the frontend).
const PATH_HEADER: &str = "x-versio-path";
/// Error a missing file reports, mapped to `null` by `tauriFs.readBytes`.
const NOT_FOUND: &str = "ENOENT";

fn percent_decode(value: &str) -> Result<String, String> {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = value.get(i + 1..i + 3).ok_or("無効なパスです")?;
            out.push(u8::from_str_radix(hex, 16).map_err(|_| "無効なパスです")?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| "無効なパスです".into())
}

fn header_path(request: &tauri::ipc::Request<'_>) -> Result<String, String> {
    let value = request
        .headers()
        .get(PATH_HEADER)
        .and_then(|v| v.to_str().ok())
        .ok_or("パスがありません")?;
    percent_decode(value)
}

/// Returns the file as a raw IPC body (an `ArrayBuffer` in the webview). A JSON
/// `Vec<u8>` turns every byte into a number: a 50 MB library.sqlite cost 2.6 GB
/// in JavaScriptCore (docs/research/library-scale-bench-2026-11.md).
#[tauri::command]
pub fn read_app_file(
    app: AppHandle,
    relative_path: String,
) -> Result<tauri::ipc::Response, String> {
    let path = resolve(&app, &relative_path)?;
    if !path.is_file() {
        return Err(NOT_FOUND.into());
    }
    fs::read(&path)
        .map(tauri::ipc::Response::new)
        .map_err(|e| e.to_string())
}

/// The bytes of a raw-body command. Normally the raw IPC body; after one failed `ipc://` request
/// Tauri sends every later call through `postMessage`, where a `Uint8Array` arrives as a JSON
/// array of numbers (slower, but writes must keep working).
fn body_bytes(body: &tauri::ipc::InvokeBody) -> Result<std::borrow::Cow<'_, [u8]>, String> {
    match body {
        tauri::ipc::InvokeBody::Raw(data) => Ok(std::borrow::Cow::Borrowed(data)),
        tauri::ipc::InvokeBody::Json(serde_json::Value::Array(items)) => items
            .iter()
            .map(|v| v.as_u64().filter(|b| *b <= 255).map(|b| b as u8))
            .collect::<Option<Vec<u8>>>()
            .map(std::borrow::Cow::Owned)
            .ok_or_else(|| "バイト列で渡してください".into()),
        _ => Err("バイト列で渡してください".into()),
    }
}

/// Takes the bytes as the raw IPC body and the path in the `x-versio-path` header.
#[tauri::command]
pub fn write_app_file(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let data = body_bytes(request.body())?;
    let relative_path = header_path(&request)?;
    let path = resolve(&app, &relative_path)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    // Atomic replace: write sidecar then rename over the destination so a crash
    // mid-write cannot leave a truncated library.sqlite / package file.
    let tmp = PathBuf::from(format!("{}.tmp", path.display()));
    fs::write(&tmp, data).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        e.to_string()
    })
}

#[tauri::command]
pub fn app_file_exists(app: AppHandle, relative_path: String) -> Result<bool, String> {
    Ok(resolve(&app, &relative_path)?.exists())
}

#[tauri::command]
pub fn remove_app_file(app: AppHandle, relative_path: String) -> Result<(), String> {
    let path = resolve(&app, &relative_path)?;
    if path.is_dir() {
        fs::remove_dir_all(&path).map_err(|e| e.to_string())?;
    } else if path.exists() {
        fs::remove_file(&path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn rename_app_file(app: AppHandle, from: String, to: String) -> Result<(), String> {
    let source = resolve(&app, &from)?;
    let dest = resolve(&app, &to)?;
    if !source.exists() {
        return Ok(());
    }
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::rename(&source, &dest).map_err(|e| e.to_string())
}

fn escape_applescript(value: &str) -> String {
    value.replace('\\', "\\\\").replace('"', "\\\"")
}

fn run_osascript(script: &str) -> Result<String, String> {
    let output = std::process::Command::new("osascript")
        .arg("-e")
        .arg(script)
        .output()
        .map_err(|e| e.to_string())?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        if err.contains("-128") || err.to_lowercase().contains("user canceled") {
            return Ok(String::new());
        }
        return Err(err.trim().to_string());
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

fn choose_save_path_with_prompt(
    default_name: &str,
    prompt: &str,
) -> Result<Option<PathBuf>, String> {
    let name = escape_applescript(default_name);
    let prompt = escape_applescript(prompt);
    let path = run_osascript(&format!(
        r#"try
set thePath to POSIX path of (choose file name with prompt "{prompt}" default name "{name}")
return thePath
on error number -128
return ""
end try"#
    ))?;
    if path.is_empty() {
        return Ok(None);
    }
    Ok(Some(PathBuf::from(path)))
}

fn choose_save_path(default_name: &str) -> Result<Option<PathBuf>, String> {
    choose_save_path_with_prompt(default_name, "書き出し先を選択")
}

fn e2e_export_path(app: &AppHandle, default_name: &str) -> Result<PathBuf, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let safe = default_name.replace(['/', '\\'], "_").replace("..", "_");
    if safe.is_empty() {
        return Err("無効な書き出し名です".into());
    }
    Ok(root.join("_acceptance").join("exports").join(safe))
}

/// When VERSIO_UI_E2E=1, skip the save dialog and write under app-data
/// `_acceptance/exports/` so CI can assert a real export without flaky dialogs.
fn resolve_export_destination(
    app: &AppHandle,
    default_name: &str,
) -> Result<Option<PathBuf>, String> {
    if crate::source_pdf::ui_e2e_enabled() {
        Ok(Some(e2e_export_path(app, default_name)?))
    } else {
        choose_save_path(default_name)
    }
}

/// One save dialog that names the export folder itself (no parent-folder pick
/// followed by an automatic nested directory).
fn resolve_export_folder(app: &AppHandle, default_name: &str) -> Result<Option<PathBuf>, String> {
    if crate::source_pdf::ui_e2e_enabled() {
        Ok(Some(e2e_export_path(app, default_name)?))
    } else {
        choose_save_path_with_prompt(default_name, "書き出しフォルダの名前と場所を選択")
    }
}

/// Finder folder picker (None when cancelled).
pub(crate) fn choose_directory(prompt: &str) -> Result<Option<PathBuf>, String> {
    choose_directory_with_prompt(prompt)
}

fn choose_directory_with_prompt(prompt: &str) -> Result<Option<PathBuf>, String> {
    let prompt = escape_applescript(prompt);
    let path = run_osascript(&format!(
        r#"try
set thePath to POSIX path of (choose folder with prompt "{prompt}")
return thePath
on error number -128
return ""
end try"#
    ))?;
    if path.is_empty() {
        return Ok(None);
    }
    Ok(Some(PathBuf::from(path)))
}

fn copy_dir_recursive(from: &Path, to: &Path) -> Result<(), String> {
    fs::create_dir_all(to).map_err(|e| e.to_string())?;
    for entry in fs::read_dir(from).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let src = entry.path();
        let dest = to.join(entry.file_name());
        if src.is_dir() {
            copy_dir_recursive(&src, &dest)?;
        } else if src.is_file() {
            if let Some(parent) = dest.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            fs::copy(&src, &dest).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// Export an app-data relative directory to a user-chosen folder (Library Backup).
#[tauri::command]
pub fn export_app_directory(
    app: AppHandle,
    relative_path: String,
    dialog_title: String,
    default_name: String,
) -> Result<Option<String>, String> {
    if default_name.is_empty()
        || default_name.contains('/')
        || default_name.contains('\\')
        || default_name.contains("..")
    {
        return Err("無効なフォルダ名です".into());
    }
    let source = resolve(&app, &relative_path)?;
    if !source.is_dir() {
        return Err("エクスポートするバックアップがありません".into());
    }
    let dest = match choose_save_path_with_prompt(&default_name, &dialog_title)? {
        Some(p) => p,
        None => return Ok(None),
    };
    if dest.exists() {
        return Err("同じ名前のフォルダが既に存在します".into());
    }
    copy_dir_recursive(&source, &dest)?;
    Ok(Some(dest.to_string_lossy().to_string()))
}

/// Copy a user-chosen backup folder into an app-data relative staging path.
#[tauri::command]
pub fn import_directory_to_app(
    app: AppHandle,
    relative_path: String,
    dialog_title: String,
) -> Result<Option<String>, String> {
    let dest = resolve(&app, &relative_path)?;
    let source = match choose_directory_with_prompt(&dialog_title)? {
        Some(p) => p,
        None => return Ok(None),
    };
    if !source.is_dir() {
        return Err("選択した場所はフォルダではありません".into());
    }
    // Require backup.json at the root of the selection
    if !source.join("backup.json").is_file() {
        return Err("backup.json が見つかりません。Versio Backup フォルダを選んでください".into());
    }
    if dest.exists() {
        fs::remove_dir_all(&dest).map_err(|e| e.to_string())?;
    }
    copy_dir_recursive(&source, &dest)?;
    Ok(Some(relative_path))
}

fn ensure_extension(path: PathBuf, ext: &str) -> PathBuf {
    let want = ext.trim_start_matches('.');
    match path.extension().and_then(|e| e.to_str()) {
        Some(existing) if existing.eq_ignore_ascii_case(want) => path,
        _ => path.with_extension(want),
    }
}

fn write_bytes_at(path: &Path, data: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(path, data).map_err(|e| e.to_string())
}

fn is_safe_asset_rel(path: &str) -> bool {
    let normalized = path.replace('\\', "/");
    if normalized.is_empty() || normalized.starts_with('/') || normalized.contains("..") {
        return false;
    }
    Path::new(&normalized)
        .components()
        .all(|c| matches!(c, Component::Normal(_)))
}

fn is_safe_export_file_name(name: &str) -> bool {
    !name.is_empty()
        && name != "."
        && name != ".."
        && !name.contains('/')
        && !name.contains('\\')
        && !name.contains("..")
        && Path::new(name)
            .components()
            .all(|component| matches!(component, Component::Normal(_)))
}

/// Let the user choose a filesystem folder for EPUB synchronization.
/// The selected path is returned to the renderer and is used only for the
/// explicit sync action; no background cloud API or account access is needed.
#[tauri::command]
pub fn choose_epub_sync_folder() -> Result<Option<String>, String> {
    Ok(choose_directory_with_prompt("EPUB同期先フォルダを選択")?
        .map(|path| path.to_string_lossy().to_string()))
}

/// Atomically write one EPUB into a user-selected iCloud Drive / Google Drive
/// folder. Repeating the same export updates the same deterministic filename;
/// unrelated files in the folder are never touched.
#[tauri::command]
pub fn sync_epub_file(
    folder_path: String,
    file_name: String,
    data: Vec<u8>,
) -> Result<String, String> {
    if !is_safe_export_file_name(&file_name) || !file_name.to_lowercase().ends_with(".epub") {
        return Err("無効なEPUBファイル名です".into());
    }
    let folder = PathBuf::from(&folder_path);
    if !folder.is_absolute() {
        return Err("同期先フォルダは絶対パスで指定してください".into());
    }
    if !folder.is_dir() {
        return Err("同期先フォルダが見つかりません".into());
    }
    let dest = folder.join(&file_name);
    if !dest.starts_with(&folder) {
        return Err("無効な同期先パスです".into());
    }
    let tmp = folder.join(format!(".{file_name}.tmp-{}", std::process::id()));
    fs::write(&tmp, &data).map_err(|e| e.to_string())?;
    if let Err(error) = fs::rename(&tmp, &dest) {
        let _ = fs::remove_file(&tmp);
        return Err(error.to_string());
    }
    Ok(dest.to_string_lossy().to_string())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportAssetInput {
    pub relative_path: String,
    pub data: Vec<u8>,
}

/// Dialog → write a single file. Frontend never supplies an absolute path.
#[tauri::command]
pub fn save_export_file(
    app: AppHandle,
    default_name: String,
    data: Vec<u8>,
) -> Result<Option<String>, String> {
    let picked = match resolve_export_destination(&app, &default_name)? {
        Some(p) => p,
        None => return Ok(None),
    };
    let ext = Path::new(&default_name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("");
    let dest = if ext.is_empty() {
        picked
    } else {
        ensure_extension(picked, ext)
    };
    write_bytes_at(&dest, &data)?;
    Ok(Some(dest.to_string_lossy().to_string()))
}

/// Dialog for a Markdown file, then write markdown + sibling asset files.
#[tauri::command]
pub fn save_markdown_export(
    app: AppHandle,
    default_name: String,
    markdown: Vec<u8>,
    assets: Vec<ExportAssetInput>,
) -> Result<Option<String>, String> {
    let picked = match resolve_export_destination(&app, &default_name)? {
        Some(p) => p,
        None => return Ok(None),
    };
    let dest = ensure_extension(picked, "md");
    write_bytes_at(&dest, &markdown)?;
    let parent = dest
        .parent()
        .ok_or_else(|| "保存先ディレクトリを解決できません".to_string())?;
    for asset in assets {
        if !is_safe_asset_rel(&asset.relative_path) {
            return Err(format!("無効なアセットパスです: {}", asset.relative_path));
        }
        let rel = asset.relative_path.replace('\\', "/");
        let out = parent.join(rel);
        if !out.starts_with(parent) {
            return Err("無効なアセットパスです".into());
        }
        write_bytes_at(&out, &asset.data)?;
    }
    Ok(Some(dest.to_string_lossy().to_string()))
}

/// One save dialog names the package folder, then writes the verification bundle into it.
#[tauri::command]
pub fn save_verification_export(
    app: AppHandle,
    paper_id: String,
    folder_name: String,
    markdown: Vec<u8>,
    assets: Vec<ExportAssetInput>,
    include_source_pdf: bool,
    source_pdf: Option<Vec<u8>>,
) -> Result<Option<String>, String> {
    if folder_name.is_empty()
        || folder_name.contains('/')
        || folder_name.contains('\\')
        || folder_name.contains("..")
    {
        return Err("無効なフォルダ名です".into());
    }
    if !crate::source_pdf::is_safe_paper_id(&paper_id) {
        return Err("無効な論文IDです".into());
    }
    let dest_root = match resolve_export_folder(&app, &folder_name)? {
        Some(p) => p,
        None => return Ok(None),
    };
    if dest_root.is_file() {
        return Err("同じ名前のファイルが既に存在します".into());
    }
    fs::create_dir_all(&dest_root).map_err(|e| e.to_string())?;
    write_bytes_at(&dest_root.join("translated.md"), &markdown)?;

    if include_source_pdf {
        let dest_pdf = dest_root.join("source.pdf");
        let src = resolve(&app, &format!("papers/{paper_id}/source.pdf"));
        if let Ok(src) = src {
            if src.is_file() {
                fs::copy(&src, &dest_pdf).map_err(|e| e.to_string())?;
            } else if let Some(bytes) = source_pdf.as_ref() {
                write_bytes_at(&dest_pdf, bytes)?;
            }
        } else if let Some(bytes) = source_pdf.as_ref() {
            write_bytes_at(&dest_pdf, bytes)?;
        }
    }

    for asset in assets {
        if !is_safe_asset_rel(&asset.relative_path) {
            return Err(format!("無効なアセットパスです: {}", asset.relative_path));
        }
        let rel = asset.relative_path.replace('\\', "/");
        let out = dest_root.join(&rel);
        if !out.starts_with(&dest_root) {
            return Err("無効なアセットパスです".into());
        }
        // Prefer package file when present; otherwise use provided bytes.
        let package_rel = if rel.starts_with("assets/") {
            format!("papers/{paper_id}/{rel}")
        } else {
            format!("papers/{paper_id}/assets/{rel}")
        };
        if let Ok(src) = resolve(&app, &package_rel) {
            if src.is_file() {
                if let Some(parent) = out.parent() {
                    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
                }
                fs::copy(&src, &out).map_err(|e| e.to_string())?;
                continue;
            }
        }
        write_bytes_at(&out, &asset.data)?;
    }

    Ok(Some(dest_root.to_string_lossy().to_string()))
}

/// What startup index sync needs from one Paper Package's `paper.json`.
#[derive(Debug, serde::Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PaperPackageSummary {
    pub id: String,
    pub revision: i64,
    pub doi: Option<String>,
}

fn summarize_packages(papers: &Path) -> Vec<PaperPackageSummary> {
    let Ok(entries) = fs::read_dir(papers) else {
        return vec![];
    };
    let mut out = vec![];
    for entry in entries.flatten() {
        let id = entry.file_name().to_string_lossy().to_string();
        if id.ends_with(".tmp") || id.ends_with(".bak") {
            continue;
        }
        let Ok(text) = fs::read_to_string(entry.path().join("paper.json")) else {
            continue;
        };
        // An unreadable paper.json is listed with revision -1 so the caller
        // still sees the package but never matches its stored revision.
        let (revision, doi) = match serde_json::from_str::<serde_json::Value>(&text) {
            Ok(value) => (
                value.get("revision").and_then(|v| v.as_i64()).unwrap_or(0),
                value
                    .get("doi")
                    .and_then(|v| v.as_str())
                    .map(|d| d.trim().to_lowercase())
                    .filter(|d| !d.is_empty()),
            ),
            Err(_) => (-1, None),
        };
        out.push(PaperPackageSummary { id, revision, doi });
    }
    out
}

/// Revision and DOI of every Paper Package in one call. Startup sync used to read
/// each `paper.json` over IPC and list every file under `papers/` recursively.
#[tauri::command]
pub async fn list_paper_packages(app: AppHandle) -> Result<Vec<PaperPackageSummary>, String> {
    let root = e2e_app_data_root(&app)?;
    tauri::async_runtime::spawn_blocking(move || summarize_packages(&root.join("papers")))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_app_files(app: AppHandle, prefix: String) -> Result<Vec<String>, String> {
    // Keep listing on the same app-data root as read/write.  In particular,
    // packaged acceptance uses VERSIO_ACCEPTANCE_HOME; resolving the
    // requested directory through that root but collecting relative paths
    // from the normal app-data directory made every freshly-written asset
    // appear missing during package validation.
    let root = e2e_app_data_root(&app)?;
    let path = resolve(&app, &prefix)?;
    if !path.exists() {
        return Ok(vec![]);
    }
    if path.is_file() {
        return Ok(vec![prefix]);
    }
    let mut files = vec![];
    collect_files(&root, &path, &mut files)?;
    files.sort();
    Ok(files)
}

#[cfg(test)]
mod tests {
    use super::{
        body_bytes, ensure_extension, is_safe_asset_rel, is_safe_relative, percent_decode,
        summarize_packages, PaperPackageSummary,
    };

    #[test]
    fn body_bytes_accepts_the_post_message_fallback() {
        use tauri::ipc::InvokeBody;
        assert_eq!(
            &*body_bytes(&InvokeBody::Raw(vec![1, 2, 255])).unwrap(),
            &[1, 2, 255]
        );
        let json = InvokeBody::Json(serde_json::json!([104, 105]));
        assert_eq!(&*body_bytes(&json).unwrap(), b"hi");
        assert!(body_bytes(&InvokeBody::Json(serde_json::json!([256]))).is_err());
        assert!(body_bytes(&InvokeBody::Json(serde_json::json!({ "a": 1 }))).is_err());
    }
    use std::path::PathBuf;

    /// `SCAN_DIR=<dir with papers/> cargo test --release --lib package_scan_scale -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn package_scan_scale() {
        let root = PathBuf::from(std::env::var("SCAN_DIR").expect("SCAN_DIR"));
        let start = std::time::Instant::now();
        let summaries = summarize_packages(&root.join("papers"));
        let summary_ms = start.elapsed().as_millis();
        let start = std::time::Instant::now();
        let mut files = vec![];
        super::collect_files(&root, &root.join("papers"), &mut files).unwrap();
        let list_ms = start.elapsed().as_millis();
        println!(
            "packages={} summary={summary_ms}ms | old recursive list: {} paths in {list_ms}ms",
            summaries.len(),
            files.len()
        );
    }

    #[test]
    fn summarizes_packages_without_tmp_or_bak() {
        let dir = std::env::temp_dir().join(format!("versio-pkg-summary-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        for (id, json) in [
            ("a", r#"{"revision": 3, "doi": " 10.1/ABC "}"#),
            ("b", r#"{"title": "no revision"}"#),
            ("c", "not json"),
            ("d.tmp", r#"{"revision": 9}"#),
        ] {
            std::fs::create_dir_all(dir.join(id)).unwrap();
            std::fs::write(dir.join(id).join("paper.json"), json).unwrap();
        }
        std::fs::create_dir_all(dir.join("e")).unwrap();
        let mut got = summarize_packages(&dir);
        got.sort_by(|x, y| x.id.cmp(&y.id));
        assert_eq!(
            got,
            vec![
                PaperPackageSummary {
                    id: "a".into(),
                    revision: 3,
                    doi: Some("10.1/abc".into())
                },
                PaperPackageSummary {
                    id: "b".into(),
                    revision: 0,
                    doi: None
                },
                PaperPackageSummary {
                    id: "c".into(),
                    revision: -1,
                    doi: None
                },
            ]
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn decodes_header_paths() {
        assert_eq!(
            percent_decode("papers%2Fa%20b%2F%E8%AB%96.md").unwrap(),
            "papers/a b/論.md"
        );
        assert_eq!(percent_decode("library.sqlite").unwrap(), "library.sqlite");
        assert!(percent_decode("bad%2").is_err());
        assert!(percent_decode("bad%zz").is_err());
    }

    #[test]
    fn accepts_package_paths() {
        assert!(is_safe_relative("library.sqlite"));
        assert!(is_safe_relative("papers/abc/original.md"));
        assert!(is_safe_relative("papers/abc.tmp/paper.json"));
    }

    #[test]
    fn rejects_traversal() {
        assert!(!is_safe_relative("../secret"));
        assert!(!is_safe_relative("/tmp/x"));
        assert!(!is_safe_relative("papers/../x"));
    }

    #[test]
    fn asset_rel_rejects_traversal() {
        assert!(is_safe_asset_rel("assets/fig-1.png"));
        assert!(!is_safe_asset_rel("../etc/passwd"));
        assert!(!is_safe_asset_rel("/tmp/x"));
    }

    #[test]
    fn ensures_extension() {
        let p = ensure_extension(PathBuf::from("/tmp/out"), "md");
        assert_eq!(p.extension().and_then(|e| e.to_str()), Some("md"));
        let p2 = ensure_extension(PathBuf::from("/tmp/out.MD"), "md");
        assert_eq!(p2, PathBuf::from("/tmp/out.MD"));
    }
}
