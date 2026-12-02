//! Note vaults: folders of Markdown the user picked (an Obsidian vault or any folder of notes).
//!
//! The frontend never handles absolute paths. It names a vault by id and a note by a path relative
//! to that vault; every path is resolved here and must stay inside the vault. Writes check the
//! caller's base revision (SHA-256 of the text it last read) so an outside edit is never
//! overwritten, and land via a temp file + rename. A watcher reports outside changes.

use notify::{RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Emitter, Manager, State};

const CONFIG_FILE: &str = "note-vaults.json";

#[derive(Clone, Serialize, Deserialize)]
pub struct VaultConfig {
    pub id: String,
    pub name: String,
    pub path: PathBuf,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultInfo {
    id: String,
    name: String,
    /// Shown in Settings only; never sent back by the frontend.
    location: String,
    available: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultNote {
    path: String,
    modified_ms: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum WriteOutcome {
    Ok { revision: String },
    Conflict { current: Option<VaultNoteContent> },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultNoteContent {
    markdown: String,
    revision: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct VaultChanged {
    vault_id: String,
    paths: Vec<String>,
}

#[derive(Default)]
pub struct NoteVaultState {
    watchers: Mutex<HashMap<String, notify::RecommendedWatcher>>,
}

pub fn revision(text: &str) -> String {
    let digest = Sha256::digest(text.as_bytes());
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

fn config_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(crate::paper_fs::e2e_app_data_root(app)?.join(CONFIG_FILE))
}

fn load_vaults(app: &AppHandle) -> Result<Vec<VaultConfig>, String> {
    let path = config_path(app)?;
    match fs::read(&path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|e| e.to_string()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(vec![]),
        Err(e) => Err(e.to_string()),
    }
}

fn save_vaults(app: &AppHandle, vaults: &[VaultConfig]) -> Result<(), String> {
    let path = config_path(app)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let data = serde_json::to_vec_pretty(vaults).map_err(|e| e.to_string())?;
    write_atomic(&path, &data)
}

fn vault_root(app: &AppHandle, vault_id: &str) -> Result<PathBuf, String> {
    let vault = load_vaults(app)?
        .into_iter()
        .find(|v| v.id == vault_id)
        .ok_or("このノートの保存先は登録されていません")?;
    vault
        .path
        .canonicalize()
        .map_err(|_| "保存先のフォルダが見つかりません".to_string())
}

/// `relative` must be a plain relative path to a `.md` file (no `..`, no hidden segments).
pub fn safe_relative(relative: &str) -> Result<PathBuf, String> {
    let rel = Path::new(relative);
    let ok = !relative.is_empty()
        && !relative.contains('\\')
        && relative.ends_with(".md")
        && rel.components().all(|c| match c {
            Component::Normal(part) => !part.to_string_lossy().starts_with('.'),
            _ => false,
        });
    if ok {
        Ok(rel.to_path_buf())
    } else {
        Err("無効なノートです".into())
    }
}

/// Resolves a note path inside the vault; the existing part of the path may not leave it (symlinks).
fn resolve(root: &Path, relative: &str) -> Result<PathBuf, String> {
    let path = root.join(safe_relative(relative)?);
    let mut probe = path.as_path();
    while !probe.exists() {
        probe = probe.parent().ok_or("無効なノートです")?;
    }
    let real = probe.canonicalize().map_err(|e| e.to_string())?;
    if !real.starts_with(root) {
        return Err("無効なノートです".into());
    }
    Ok(path)
}

fn write_atomic(path: &Path, data: &[u8]) -> Result<(), String> {
    let name = path.file_name().ok_or("無効なパスです")?.to_string_lossy();
    let tmp = path.with_file_name(format!(".{name}.versio-tmp"));
    fs::write(&tmp, data).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        e.to_string()
    })
}

fn read_text(path: &Path) -> Result<Option<String>, String> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(String::from_utf8_lossy(&bytes).into_owned())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

fn collect_notes(root: &Path, dir: &Path, out: &mut Vec<VaultNote>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with('.') || name == "node_modules" {
            continue;
        }
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        let path = entry.path();
        if kind.is_dir() {
            collect_notes(root, &path, out);
        } else if kind.is_file() && name.ends_with(".md") {
            let modified_ms = entry
                .metadata()
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            if let Ok(rel) = path.strip_prefix(root) {
                out.push(VaultNote {
                    path: rel.to_string_lossy().replace('\\', "/"),
                    modified_ms,
                });
            }
        }
    }
}

/// Watches `root` recursively and reports changed paths relative to it (hidden ones skipped).
fn watch_dir(
    root: PathBuf,
    on_change: impl Fn(Vec<String>) + Send + 'static,
) -> Option<notify::RecommendedWatcher> {
    let watch_root = root.clone();
    let mut watcher = notify::recommended_watcher(move |result: notify::Result<notify::Event>| {
        let Ok(event) = result else { return };
        let paths: Vec<String> = event
            .paths
            .iter()
            .filter_map(|p| p.strip_prefix(&watch_root).ok())
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .filter(|p| !p.is_empty() && !p.split('/').any(|part| part.starts_with('.')))
            .collect();
        if !paths.is_empty() {
            on_change(paths);
        }
    })
    .ok()?;
    watcher.watch(&root, RecursiveMode::Recursive).ok()?;
    Some(watcher)
}

fn start_watch(app: &AppHandle, state: &NoteVaultState, vault: &VaultConfig) {
    let Ok(root) = vault.path.canonicalize() else {
        return;
    };
    let handle = app.clone();
    let vault_id = vault.id.clone();
    let watcher = watch_dir(root, move |paths| {
        let _ = handle.emit(
            "note-vault-changed",
            VaultChanged {
                vault_id: vault_id.clone(),
                paths,
            },
        );
    });
    if let Some(watcher) = watcher {
        state
            .watchers
            .lock()
            .unwrap()
            .insert(vault.id.clone(), watcher);
    }
}

/// Starts watching every registered vault (app start).
pub fn watch_all(app: &AppHandle) {
    let state = app.state::<NoteVaultState>();
    for vault in load_vaults(app).unwrap_or_default() {
        start_watch(app, &state, &vault);
    }
}

fn info(vault: &VaultConfig) -> VaultInfo {
    VaultInfo {
        id: vault.id.clone(),
        name: vault.name.clone(),
        location: vault.path.to_string_lossy().into_owned(),
        available: vault.path.is_dir(),
    }
}

#[tauri::command]
pub fn note_vault_list(app: AppHandle) -> Result<Vec<VaultInfo>, String> {
    Ok(load_vaults(&app)?.iter().map(info).collect())
}

/// Asks for a folder (Finder dialog) and registers it. None when cancelled.
#[tauri::command]
pub async fn note_vault_add(
    app: AppHandle,
    state: State<'_, NoteVaultState>,
) -> Result<Option<VaultInfo>, String> {
    let Some(dir) = crate::paper_fs::choose_directory(
        "ノートを保存するフォルダ（Obsidian の Vault など）を選んでください",
    )?
    else {
        return Ok(None);
    };
    let dir = dir.canonicalize().map_err(|e| e.to_string())?;
    let mut vaults = load_vaults(&app)?;
    if let Some(existing) = vaults.iter().find(|v| v.path == dir) {
        return Ok(Some(info(existing)));
    }
    let name = dir
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "ノート".into());
    let id = revision(&format!("{}:{}", dir.display(), std::process::id()))[..12].to_string();
    let vault = VaultConfig {
        id,
        name,
        path: dir,
    };
    vaults.push(vault.clone());
    save_vaults(&app, &vaults)?;
    start_watch(&app, &state, &vault);
    Ok(Some(info(&vault)))
}

/// Unregisters a vault. The folder and its notes are left untouched.
#[tauri::command]
pub fn note_vault_remove(
    app: AppHandle,
    state: State<'_, NoteVaultState>,
    vault_id: String,
) -> Result<(), String> {
    let vaults: Vec<_> = load_vaults(&app)?
        .into_iter()
        .filter(|v| v.id != vault_id)
        .collect();
    save_vaults(&app, &vaults)?;
    state.watchers.lock().unwrap().remove(&vault_id);
    Ok(())
}

#[tauri::command]
pub fn note_vault_list_notes(app: AppHandle, vault_id: String) -> Result<Vec<VaultNote>, String> {
    let root = vault_root(&app, &vault_id)?;
    let mut out = vec![];
    collect_notes(&root, &root, &mut out);
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}

#[tauri::command]
pub fn note_vault_read(
    app: AppHandle,
    vault_id: String,
    path: String,
) -> Result<Option<VaultNoteContent>, String> {
    let root = vault_root(&app, &vault_id)?;
    Ok(
        read_text(&resolve(&root, &path)?)?.map(|markdown| VaultNoteContent {
            revision: revision(&markdown),
            markdown,
        }),
    )
}

/// Writes only while the file is still at `base_revision` (None: only if it does not exist).
#[tauri::command]
pub fn note_vault_write(
    app: AppHandle,
    vault_id: String,
    path: String,
    markdown: String,
    base_revision: Option<String>,
) -> Result<WriteOutcome, String> {
    let root = vault_root(&app, &vault_id)?;
    let target = resolve(&root, &path)?;
    let current = read_text(&target)?;
    let current_revision = current.as_deref().map(revision);
    if current_revision != base_revision {
        return Ok(WriteOutcome::Conflict {
            current: current.map(|markdown| VaultNoteContent {
                revision: revision(&markdown),
                markdown,
            }),
        });
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    write_atomic(&target, markdown.as_bytes())?;
    Ok(WriteOutcome::Ok {
        revision: revision(&markdown),
    })
}

/// Moves a note to a new relative path. Fails when the destination exists.
#[tauri::command]
pub fn note_vault_rename(
    app: AppHandle,
    vault_id: String,
    from: String,
    to: String,
) -> Result<(), String> {
    let root = vault_root(&app, &vault_id)?;
    let source = resolve(&root, &from)?;
    let dest = resolve(&root, &to)?;
    if dest.exists() {
        return Err("同じ名前のノートがあります".into());
    }
    fs::rename(source, dest).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn note_vault_exists(app: AppHandle, vault_id: String, path: String) -> Result<bool, String> {
    let root = vault_root(&app, &vault_id)?;
    Ok(resolve(&root, &path)?.exists())
}

/// Moves a note to the macOS Trash (recoverable in Finder). Other platforms delete it.
#[tauri::command]
pub fn note_vault_trash(app: AppHandle, vault_id: String, path: String) -> Result<String, String> {
    let root = vault_root(&app, &vault_id)?;
    let target = resolve(&root, &path)?;
    if !target.is_file() {
        return Err("ノートが見つかりません".into());
    }
    #[cfg(target_os = "macos")]
    {
        use objc2_foundation::{NSFileManager, NSString, NSURL};
        let url = NSURL::fileURLWithPath(&NSString::from_str(&target.to_string_lossy()));
        let mut resulting: Option<objc2::rc::Retained<NSURL>> = None;
        NSFileManager::defaultManager()
            .trashItemAtURL_resultingItemURL_error(&url, Some(&mut resulting))
            .map_err(|e| e.localizedDescription().to_string())?;
        // Where Finder put it, so the Versio trash screen can move it back.
        resulting
            .and_then(|url| url.path())
            .map(|path| path.to_string())
            .ok_or_else(|| "ゴミ箱の場所が分かりません".into())
    }
    #[cfg(not(target_os = "macos"))]
    {
        fs::remove_file(target).map_err(|e| e.to_string())?;
        Ok(String::new())
    }
}

/// A note file inside the user's Trash (`~/.Trash`, or `/Volumes/<v>/.Trashes/<uid>`), as `note_vault_trash` returned it.
/// Restore and purge accept nothing else, so they never touch arbitrary files.
fn trashed_note(trashed: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(trashed);
    let plain = path.is_absolute()
        && path
            .components()
            .all(|c| matches!(c, Component::RootDir | Component::Normal(_)));
    let is_md = path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("md"));
    if !plain || !is_md {
        return Err("無効なノートです".into());
    }
    let home_trash = std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".Trash"));
    let in_home_trash = home_trash.is_some_and(|trash| path.parent() == Some(trash.as_path()));
    let in_volume_trash = path.starts_with("/Volumes")
        && path
            .parent()
            .and_then(Path::parent)
            .and_then(Path::file_name)
            .is_some_and(|n| n == ".Trashes");
    if !in_home_trash && !in_volume_trash {
        return Err("無効なノートです".into());
    }
    Ok(path)
}

#[tauri::command]
pub fn note_vault_untrash(
    app: AppHandle,
    vault_id: String,
    trashed: String,
    path: String,
) -> Result<(), String> {
    let source = trashed_note(&trashed)?;
    if !source.is_file() {
        return Err("ゴミ箱にノートが見つかりません".into());
    }
    let root = vault_root(&app, &vault_id)?;
    let dest = resolve(&root, &path)?;
    if dest.exists() {
        return Err("同じ名前のノートがあります".into());
    }
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    if fs::rename(&source, &dest).is_err() {
        // The Trash may sit on another volume than the vault.
        fs::copy(&source, &dest).map_err(|e| e.to_string())?;
        fs::remove_file(&source).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn note_vault_purge_trashed(trashed: String) -> Result<(), String> {
    let path = trashed_note(&trashed)?;
    match fs::remove_file(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

const IMAGE_EXTENSIONS: [&str; 6] = ["png", "jpg", "jpeg", "gif", "webp", "svg"];

fn is_image(path: &Path) -> bool {
    path.extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .is_some_and(|e| IMAGE_EXTENSIONS.contains(&e.as_str()))
}

/// Only plain, visible path segments (no `..`, no root, no `.obsidian`-style hidden folders).
fn plain_relative(path: &Path) -> bool {
    path.components().all(|c| match c {
        Component::Normal(part) => !part.to_string_lossy().starts_with('.'),
        _ => false,
    })
}

/// Vault-relative folder for a note's new images: Obsidian's "attachment folder" setting when the
/// vault has one, otherwise `attachments/` next to the note.
pub fn attachment_dir(setting: Option<&str>, note: &Path) -> PathBuf {
    let note_dir = note.parent().unwrap_or(Path::new("")).to_path_buf();
    let fallback = note_dir.join("attachments");
    let dir = match setting.map(str::trim) {
        None | Some("") => return fallback,
        Some("/") => PathBuf::new(),
        Some(".") => note_dir,
        Some(s) if s.starts_with("./") => {
            note_dir.join(s.trim_start_matches("./").trim_end_matches('/'))
        }
        Some(s) => PathBuf::from(s.trim_matches('/')),
    };
    if plain_relative(&dir) {
        dir
    } else {
        fallback
    }
}

fn obsidian_attachment_setting(root: &Path) -> Option<String> {
    let text = fs::read_to_string(root.join(".obsidian").join("app.json")).ok()?;
    let value: serde_json::Value = serde_json::from_str(&text).ok()?;
    value
        .get("attachmentFolderPath")?
        .as_str()
        .map(str::to_string)
}

/// `to` (vault-relative) as seen from the folder `from` (vault-relative), with `/` separators.
pub fn relative_from(from: &Path, to: &Path) -> String {
    let a: Vec<_> = from.components().collect();
    let b: Vec<_> = to.components().collect();
    let common = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    let mut parts: Vec<String> = vec!["..".into(); a.len() - common];
    parts.extend(
        b[common..]
            .iter()
            .map(|c| c.as_os_str().to_string_lossy().into_owned()),
    );
    parts.join("/")
}

/// Lexically joins `src` onto the folder `base`; None when it climbs out of the vault.
fn join_inside(base: &Path, src: &str) -> Option<PathBuf> {
    let mut out: Vec<String> = base
        .components()
        .map(|c| c.as_os_str().to_string_lossy().into_owned())
        .collect();
    for part in src.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                out.pop()?;
            }
            p if p.starts_with('.') || p.contains('\\') => return None,
            p => out.push(p.to_string()),
        }
    }
    Some(out.iter().collect())
}

fn inside_root(root: &Path, path: &Path) -> Result<(), String> {
    let real = path
        .canonicalize()
        .map_err(|_| "画像が見つかりません".to_string())?;
    if real.starts_with(root) {
        Ok(())
    } else {
        Err("無効な画像です".into())
    }
}

/// Saves image bytes (base64) for the note at `note_path` and returns the Markdown `src`, relative
/// to the note's folder. Never overwrites: a taken name gets ` 2`, ` 3`, …
#[tauri::command]
pub fn note_vault_save_image(
    app: AppHandle,
    vault_id: String,
    note_path: String,
    file_name: String,
    data: String,
) -> Result<String, String> {
    use base64::Engine as _;
    let root = vault_root(&app, &vault_id)?;
    let note = safe_relative(&note_path)?;
    let name = Path::new(&file_name);
    if file_name.contains('/')
        || file_name.contains('\\')
        || file_name.starts_with('.')
        || file_name.len() > 200
        || !is_image(name)
    {
        return Err("無効な画像の名前です".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.as_bytes())
        .map_err(|e| format!("画像を読み取れませんでした: {e}"))?;
    let dir = attachment_dir(obsidian_attachment_setting(&root).as_deref(), &note);
    let abs_dir = root.join(&dir);
    fs::create_dir_all(&abs_dir).map_err(|e| e.to_string())?;
    inside_root(&root, &abs_dir)?;
    let stem = name
        .file_stem()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    let ext = name
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    let mut candidate = file_name.clone();
    let mut n = 2;
    while abs_dir.join(&candidate).exists() {
        candidate = format!("{stem} {n}.{ext}");
        n += 1;
    }
    write_atomic(&abs_dir.join(&candidate), &bytes)?;
    Ok(relative_from(
        note.parent().unwrap_or(Path::new("")),
        &dir.join(&candidate),
    ))
}

/// Bytes of an image a note links to: `src` (already percent-decoded) relative to the note's
/// folder, or to the vault root as Obsidian also resolves it.
#[tauri::command]
pub fn note_vault_read_image(
    app: AppHandle,
    vault_id: String,
    note_path: String,
    src: String,
) -> Result<tauri::ipc::Response, String> {
    let root = vault_root(&app, &vault_id)?;
    let note = safe_relative(&note_path)?;
    let note_dir = note.parent().unwrap_or(Path::new(""));
    let candidates = [
        join_inside(note_dir, &src),
        join_inside(Path::new(""), &src),
    ];
    for rel in candidates.into_iter().flatten() {
        let path = root.join(&rel);
        if !is_image(&path) || !path.is_file() {
            continue;
        }
        inside_root(&root, &path)?;
        return fs::read(&path)
            .map(tauri::ipc::Response::new)
            .map_err(|e| e.to_string());
    }
    Err("画像が見つかりません".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn attachment_dir_follows_obsidian_setting() {
        let note = Path::new("research/paper.md");
        let dir = |s: Option<&str>| attachment_dir(s, note);
        assert_eq!(dir(None), PathBuf::from("research/attachments"));
        assert_eq!(dir(Some("")), PathBuf::from("research/attachments"));
        assert_eq!(dir(Some("/")), PathBuf::new());
        assert_eq!(dir(Some("./")), PathBuf::from("research"));
        assert_eq!(dir(Some("./img")), PathBuf::from("research/img"));
        assert_eq!(dir(Some("Assets/Images")), PathBuf::from("Assets/Images"));
        assert_eq!(dir(Some("../out")), PathBuf::from("research/attachments"));
        assert_eq!(dir(Some(".hidden")), PathBuf::from("research/attachments"));
    }

    #[test]
    fn image_src_is_relative_to_the_note() {
        assert_eq!(
            relative_from(Path::new("a/b"), Path::new("a/b/attachments/x.png")),
            "attachments/x.png"
        );
        assert_eq!(
            relative_from(Path::new("a/b"), Path::new("img/x.png")),
            "../../img/x.png"
        );
        assert_eq!(relative_from(Path::new(""), Path::new("x.png")), "x.png");
        assert_eq!(
            join_inside(Path::new("a/b"), "../../img/x.png"),
            Some(PathBuf::from("img/x.png"))
        );
        assert_eq!(join_inside(Path::new("a"), "../../x.png"), None);
        assert_eq!(join_inside(Path::new(""), ".obsidian/x.png"), None);
    }

    #[test]
    fn rejects_paths_that_leave_the_vault_or_hide() {
        assert!(safe_relative("a/b.md").is_ok());
        for bad in [
            "../a.md",
            "/abs.md",
            "a/../../b.md",
            ".obsidian/x.md",
            "a.txt",
            "",
            "a\\b.md",
        ] {
            assert!(safe_relative(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn trashed_note_only_accepts_trash_files() {
        let home = std::env::var("HOME").unwrap();
        assert!(trashed_note(&format!("{home}/.Trash/メモ.md")).is_ok());
        assert!(trashed_note("/Volumes/Data/.Trashes/501/メモ.md").is_ok());
        assert!(trashed_note(&format!("{home}/.Trash/../Documents/メモ.md")).is_err());
        assert!(trashed_note(&format!("{home}/Documents/メモ.md")).is_err());
        assert!(trashed_note(&format!("{home}/.Trash/sub/メモ.md")).is_err());
        assert!(trashed_note(&format!("{home}/.Trash/app.sh")).is_err());
    }

    #[test]
    fn resolve_blocks_symlink_escape() {
        let base = std::env::temp_dir().join(format!("versio-vault-test-{}", std::process::id()));
        let root = base.join("vault");
        let outside = base.join("outside");
        fs::create_dir_all(&root).unwrap();
        fs::create_dir_all(&outside).unwrap();
        std::os::unix::fs::symlink(&outside, root.join("link")).unwrap();
        let root = root.canonicalize().unwrap();
        assert!(resolve(&root, "note.md").is_ok());
        assert!(resolve(&root, "sub/new.md").is_ok());
        assert!(resolve(&root, "link/x.md").is_err());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn watcher_reports_outside_edits_relative_to_the_vault() {
        let base = std::env::temp_dir().join(format!("versio-vault-watch-{}", std::process::id()));
        fs::create_dir_all(base.join("sub")).unwrap();
        let root = base.canonicalize().unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        let _watcher = watch_dir(root.clone(), move |paths| {
            let _ = tx.send(paths);
        })
        .expect("watcher");
        std::thread::sleep(std::time::Duration::from_millis(300));
        fs::write(root.join("sub/note.md"), "edited outside").unwrap();
        fs::write(root.join(".hidden.md"), "x").unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        let mut seen = vec![];
        while std::time::Instant::now() < deadline
            && !seen.iter().any(|p: &String| p == "sub/note.md")
        {
            if let Ok(paths) = rx.recv_timeout(std::time::Duration::from_millis(200)) {
                seen.extend(paths);
            }
        }
        assert!(seen.iter().any(|p| p == "sub/note.md"), "{seen:?}");
        assert!(!seen.iter().any(|p| p.starts_with('.')), "{seen:?}");
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn revision_is_sha256_hex() {
        assert_eq!(
            revision(""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
    }
}
