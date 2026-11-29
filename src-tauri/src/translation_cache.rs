//! Translation cache in a native SQLite file (`translation-cache.sqlite`).
//!
//! It used to be a sql.js table (~94 KB per paper), held in memory and written
//! out with all of library.sqlite on every change
//! (docs/research/library-scale-bench-2026-11.md). "Clear" moves the rows to
//! `translation_cache_cleared` so the Settings toast can undo it without
//! sending the whole cache to the webview.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Mutex;
use tauri::{AppHandle, State};

const FILE: &str = "translation-cache.sqlite";

#[derive(Default)]
pub struct TranslationCacheState(Mutex<Option<Connection>>);

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CacheKey {
    pub text_hash: String,
    pub model: String,
    pub model_version: String,
    pub source_language: String,
    pub target_language: String,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CacheEntry {
    #[serde(flatten)]
    pub key: CacheKey,
    pub translated_text: String,
    pub cached_at: i64,
}

const COLUMNS: &str = "text_hash TEXT NOT NULL, model TEXT NOT NULL, model_version TEXT NOT NULL,
     source_language TEXT NOT NULL, target_language TEXT NOT NULL,
     translated_text TEXT NOT NULL, cached_at INTEGER NOT NULL,
     PRIMARY KEY (text_hash, model, model_version, source_language, target_language)";

pub(crate) fn open(path: &Path) -> rusqlite::Result<Connection> {
    let conn = Connection::open(path)?;
    conn.execute_batch(&format!(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         CREATE TABLE IF NOT EXISTS translation_cache ({COLUMNS}) WITHOUT ROWID;
         CREATE TABLE IF NOT EXISTS translation_cache_cleared ({COLUMNS}) WITHOUT ROWID;"
    ))?;
    Ok(conn)
}

pub(crate) fn get(conn: &Connection, key: &CacheKey) -> rusqlite::Result<Option<String>> {
    conn.prepare_cached(
        "SELECT translated_text FROM translation_cache
         WHERE text_hash = ?1 AND model = ?2 AND model_version = ?3
           AND source_language = ?4 AND target_language = ?5",
    )?
    .query_row(
        params![
            key.text_hash,
            key.model,
            key.model_version,
            key.source_language,
            key.target_language
        ],
        |row| row.get(0),
    )
    .optional()
}

pub(crate) fn put(conn: &mut Connection, entries: &[CacheEntry]) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    {
        let mut stmt = tx.prepare_cached(
            "INSERT INTO translation_cache
               (text_hash, model, model_version, source_language, target_language, translated_text, cached_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(text_hash, model, model_version, source_language, target_language) DO UPDATE SET
               translated_text = excluded.translated_text, cached_at = excluded.cached_at",
        )?;
        for entry in entries {
            let key = &entry.key;
            stmt.execute(params![
                key.text_hash,
                key.model,
                key.model_version,
                key.source_language,
                key.target_language,
                entry.translated_text,
                entry.cached_at
            ])?;
        }
    }
    tx.commit()
}

/// Deletes one model's rows, or every row (kept for `restore`) when `model` is None.
pub(crate) fn clear(conn: &mut Connection, model: Option<&str>) -> rusqlite::Result<usize> {
    let tx = conn.transaction()?;
    let count = match model {
        Some(model) => tx.execute("DELETE FROM translation_cache WHERE model = ?1", [model])?,
        None => {
            tx.execute("DELETE FROM translation_cache_cleared", [])?;
            let moved = tx.execute(
                "INSERT INTO translation_cache_cleared SELECT * FROM translation_cache",
                [],
            )?;
            tx.execute("DELETE FROM translation_cache", [])?;
            moved
        }
    };
    tx.commit()?;
    Ok(count)
}

/// Brings back the rows the last full `clear` removed; entries written since win.
pub(crate) fn restore(conn: &mut Connection) -> rusqlite::Result<usize> {
    let tx = conn.transaction()?;
    let restored = tx.execute(
        "INSERT OR IGNORE INTO translation_cache SELECT * FROM translation_cache_cleared",
        [],
    )?;
    tx.execute("DELETE FROM translation_cache_cleared", [])?;
    tx.commit()?;
    Ok(restored)
}

fn with_conn<T>(
    app: &AppHandle,
    state: &TranslationCacheState,
    work: impl FnOnce(&mut Connection) -> rusqlite::Result<T>,
) -> Result<T, String> {
    let mut guard = state
        .0
        .lock()
        .map_err(|_| "翻訳キャッシュを開けません".to_string())?;
    if guard.is_none() {
        let root = crate::paper_fs::e2e_app_data_root(app)?;
        std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
        *guard = Some(open(&root.join(FILE)).map_err(|e| e.to_string())?);
    }
    let conn = guard.as_mut().ok_or("翻訳キャッシュを開けません")?;
    work(conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn translation_cache_get(
    app: AppHandle,
    state: State<'_, TranslationCacheState>,
    key: CacheKey,
) -> Result<Option<String>, String> {
    with_conn(&app, &state, |conn| get(conn, &key))
}

#[tauri::command]
pub async fn translation_cache_put(
    app: AppHandle,
    state: State<'_, TranslationCacheState>,
    entries: Vec<CacheEntry>,
) -> Result<(), String> {
    with_conn(&app, &state, |conn| put(conn, &entries))
}

#[tauri::command]
pub async fn translation_cache_clear(
    app: AppHandle,
    state: State<'_, TranslationCacheState>,
    model: Option<String>,
) -> Result<usize, String> {
    with_conn(&app, &state, |conn| clear(conn, model.as_deref()))
}

#[tauri::command]
pub async fn translation_cache_restore(
    app: AppHandle,
    state: State<'_, TranslationCacheState>,
) -> Result<usize, String> {
    with_conn(&app, &state, restore)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(hash: &str, model: &str) -> CacheKey {
        CacheKey {
            text_hash: hash.into(),
            model: model.into(),
            model_version: "1".into(),
            source_language: "en".into(),
            target_language: "ja".into(),
        }
    }

    fn entry(hash: &str, model: &str, text: &str) -> CacheEntry {
        CacheEntry {
            key: key(hash, model),
            translated_text: text.into(),
            cached_at: 1,
        }
    }

    #[test]
    fn put_get_and_overwrite() {
        let mut conn = open(Path::new(":memory:")).unwrap();
        put(&mut conn, &[entry("a", "plamo", "あ")]).unwrap();
        assert_eq!(
            get(&conn, &key("a", "plamo")).unwrap().as_deref(),
            Some("あ")
        );
        put(&mut conn, &[entry("a", "plamo", "い")]).unwrap();
        assert_eq!(
            get(&conn, &key("a", "plamo")).unwrap().as_deref(),
            Some("い")
        );
        assert_eq!(get(&conn, &key("a", "other")).unwrap(), None);
    }

    #[test]
    fn clear_by_model_keeps_other_models() {
        let mut conn = open(Path::new(":memory:")).unwrap();
        put(
            &mut conn,
            &[entry("a", "plamo", "あ"), entry("a", "old", "旧")],
        )
        .unwrap();
        assert_eq!(clear(&mut conn, Some("old")).unwrap(), 1);
        assert!(get(&conn, &key("a", "plamo")).unwrap().is_some());
    }

    #[test]
    fn clear_all_can_be_undone_and_newer_rows_win() {
        let mut conn = open(Path::new(":memory:")).unwrap();
        put(
            &mut conn,
            &[entry("a", "plamo", "あ"), entry("b", "plamo", "べ")],
        )
        .unwrap();
        assert_eq!(clear(&mut conn, None).unwrap(), 2);
        assert_eq!(get(&conn, &key("a", "plamo")).unwrap(), None);
        put(&mut conn, &[entry("a", "plamo", "新")]).unwrap();
        assert_eq!(restore(&mut conn).unwrap(), 1);
        assert_eq!(
            get(&conn, &key("a", "plamo")).unwrap().as_deref(),
            Some("新")
        );
        assert_eq!(
            get(&conn, &key("b", "plamo")).unwrap().as_deref(),
            Some("べ")
        );
        assert_eq!(restore(&mut conn).unwrap(), 0);
    }
}
