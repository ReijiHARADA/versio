//! Notion connection (opt-in). The user pastes an Internal Integration token in Settings; it is kept
//! in the macOS Keychain and never handed back to the WebView. The frontend sends API requests
//! through `notion_request`, which only allows the page / block / search endpoints, spaces requests
//! to Notion's 3 requests per second and retries rate limits and server errors.

use serde::Serialize;
use std::fs;
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const API: &str = "https://api.notion.com";
const NOTION_VERSION: &str = "2022-06-28";
const KEYCHAIN_SERVICE: &str = "com.harada.versio.notion";
const KEYCHAIN_ACCOUNT: &str = "integration-token";
/// Notion allows an average of three requests per second per integration.
const MIN_INTERVAL: Duration = Duration::from_millis(340);

static LAST_REQUEST: Mutex<Option<Instant>> = Mutex::new(None);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotionResponse {
    status: u16,
    body: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotionStatus {
    connected: bool,
    /// The integration's name as Notion reports it.
    name: Option<String>,
}

fn entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT).map_err(|e| e.to_string())
}

/// The token read from the Keychain this launch (outer None: not read yet). Reading once matters:
/// macOS asks for Keychain access on each read until the user picks "Always Allow", and a rebuilt
/// ad-hoc signed app counts as a new app, so per-request reads stacked one dialog per request.
static TOKEN: Mutex<Option<Option<String>>> = Mutex::new(None);

fn stored_token() -> Option<String> {
    // Held across the read so concurrent requests wait for the one dialog instead of opening more.
    let mut cached = TOKEN.lock().unwrap_or_else(|e| e.into_inner());
    if cached.is_none() {
        match entry().ok()?.get_password() {
            Ok(token) => *cached = Some(Some(token).filter(|t| !t.is_empty())),
            Err(keyring::Error::NoEntry) => *cached = Some(None),
            // Denied or failed: not cached, so a later request can ask again.
            Err(_) => return None,
        }
    }
    cached.clone().flatten()
}

fn remember_token(token: Option<String>) {
    *TOKEN.lock().unwrap_or_else(|e| e.into_inner()) = Some(token);
}

/// Only these endpoints: search, pages, blocks and their children, and the bot user.
pub fn allowed(method: &str, path: &str) -> bool {
    let (path, _query) = path.split_once('?').unwrap_or((path, ""));
    let parts: Vec<&str> = path.split('/').collect();
    let id_ok = |s: &str| {
        !s.is_empty() && s.len() <= 64 && s.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
    };
    match (method, parts.as_slice()) {
        ("POST", ["", "v1", "search"]) => true,
        ("GET", ["", "v1", "users", "me"]) => true,
        ("POST", ["", "v1", "pages"]) => true,
        ("GET" | "PATCH", ["", "v1", "pages", id]) => id_ok(id),
        ("GET" | "PATCH" | "DELETE", ["", "v1", "blocks", id]) => id_ok(id),
        ("GET" | "PATCH", ["", "v1", "blocks", id, "children"]) => id_ok(id),
        _ => false,
    }
}

/// Escapes a value for a curl config file line (`key = "value"`).
fn config_quote(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('"');
    for c in value.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn wait_turn() {
    let mut last = LAST_REQUEST.lock().unwrap();
    if let Some(at) = *last {
        let elapsed = at.elapsed();
        if elapsed < MIN_INTERVAL {
            std::thread::sleep(MIN_INTERVAL - elapsed);
        }
    }
    *last = Some(Instant::now());
}

/// One HTTPS request. The token and body go to curl on stdin (`--config -`), never in argv.
/// What a request carries: a JSON body, or a file sent as multipart form field `file`.
#[derive(Clone, Copy)]
enum Payload<'a> {
    Json(Option<&'a str>),
    File {
        path: &'a Path,
        content_type: &'a str,
    },
}

fn send(
    token: &str,
    method: &str,
    path: &str,
    payload: Payload<'_>,
) -> Result<(u16, String, Option<u64>), String> {
    let mut config = format!(
        "url = {}\nrequest = {}\nheader = {}\nheader = {}\n",
        config_quote(&format!("{API}{path}")),
        config_quote(method),
        config_quote(&format!("Authorization: Bearer {token}")),
        config_quote(&format!("Notion-Version: {NOTION_VERSION}")),
    );
    match payload {
        Payload::Json(body) => {
            config.push_str("header = \"Content-Type: application/json\"\n");
            if let Some(body) = body {
                config.push_str(&format!("data-binary = {}\n", config_quote(body)));
            }
        }
        Payload::File { path, content_type } => {
            let form = format!("file=@\"{}\";type={content_type}", path.display());
            config.push_str(&format!("form = {}\n", config_quote(&form)));
        }
    }
    let mut child = Command::new("/usr/bin/curl")
        .args([
            "-sS",
            "--proto",
            "=https",
            "--max-time",
            "30",
            "--config",
            "-",
        ])
        .args(["-D", "/dev/stderr", "-w", "\n%{http_code}"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("通信を開始できませんでした: {e}"))?;
    child
        .stdin
        .take()
        .ok_or("通信を開始できませんでした")?
        .write_all(config.as_bytes())
        .map_err(|e| e.to_string())?;
    let output = child.wait_with_output().map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err("Notion に接続できませんでした".into());
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let (body, code) = stdout.rsplit_once('\n').unwrap_or(("", &stdout));
    let status = code.trim().parse::<u16>().unwrap_or(0);
    let retry_after = String::from_utf8_lossy(&output.stderr)
        .lines()
        .find_map(|line| {
            let (name, value) = line.split_once(':')?;
            name.trim()
                .eq_ignore_ascii_case("retry-after")
                .then(|| value.trim().parse::<u64>().ok())?
        });
    Ok((status, body.to_string(), retry_after))
}

/// Sends with spacing and retries (429 honours Retry-After; 5xx backs off), up to 4 tries.
fn request(
    token: &str,
    method: &str,
    path: &str,
    body: Option<&str>,
) -> Result<NotionResponse, String> {
    request_with(token, method, path, Payload::Json(body))
}

fn request_with(
    token: &str,
    method: &str,
    path: &str,
    payload: Payload<'_>,
) -> Result<NotionResponse, String> {
    let mut delay = Duration::from_millis(800);
    for attempt in 0..4 {
        wait_turn();
        let (status, text, retry_after) = send(token, method, path, payload)?;
        let retry = status == 429 || (500..600).contains(&status);
        if !retry || attempt == 3 {
            return Ok(NotionResponse { status, body: text });
        }
        let wait = retry_after
            .map(Duration::from_secs)
            .unwrap_or(delay)
            .min(Duration::from_secs(30));
        std::thread::sleep(wait);
        delay *= 2;
    }
    unreachable!()
}

fn bot_name(body: &str) -> Option<String> {
    let value: serde_json::Value = serde_json::from_str(body).ok()?;
    value
        .get("name")
        .and_then(|n| n.as_str())
        .map(str::to_string)
}

#[tauri::command]
pub async fn notion_status() -> Result<NotionStatus, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let Some(token) = stored_token() else {
            return Ok(NotionStatus {
                connected: false,
                name: None,
            });
        };
        let res = request(&token, "GET", "/v1/users/me", None)?;
        Ok(NotionStatus {
            connected: res.status == 200,
            name: if res.status == 200 {
                bot_name(&res.body)
            } else {
                None
            },
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Checks the token against Notion, then keeps it in the Keychain.
#[tauri::command]
pub async fn notion_connect(token: String) -> Result<NotionStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let token = token.trim().to_string();
        if token.is_empty() || token.chars().any(char::is_whitespace) {
            return Err("トークンの形式が正しくありません".to_string());
        }
        let res = request(&token, "GET", "/v1/users/me", None)?;
        if res.status == 401 {
            return Err("トークンが無効です".into());
        }
        if res.status != 200 {
            return Err(format!("Notion がエラーを返しました ({})", res.status));
        }
        entry()?
            .set_password(&token)
            .map_err(|e| format!("キーチェーンに保存できませんでした: {e}"))?;
        remember_token(Some(token.clone()));
        Ok(NotionStatus {
            connected: true,
            name: bot_name(&res.body),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn notion_disconnect() -> Result<(), String> {
    remember_token(None);
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub async fn notion_request(
    method: String,
    path: String,
    body: Option<String>,
) -> Result<NotionResponse, String> {
    if !allowed(&method, &path) {
        return Err("許可されていない Notion API です".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let token = stored_token().ok_or("Notion に接続されていません")?;
        request(&token, &method, &path, body.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
}

const UPLOAD_TYPES: [(&str, &str); 4] = [
    ("png", "image/png"),
    ("jpg", "image/jpeg"),
    ("jpeg", "image/jpeg"),
    ("webp", "image/webp"),
];

/// Uploads an image (base64) with Notion's File Upload API and returns the upload id, which a new
/// image block then references as `{ type: "file_upload", file_upload: { id } }`.
#[tauri::command]
pub async fn notion_upload_image(file_name: String, data: String) -> Result<String, String> {
    use base64::Engine as _;
    let ext = file_name
        .rsplit_once('.')
        .map(|(_, e)| e.to_ascii_lowercase())
        .unwrap_or_default();
    let content_type = UPLOAD_TYPES
        .iter()
        .find(|(e, _)| *e == ext)
        .map(|(_, t)| *t)
        .ok_or("Notion に送れない画像の形式です")?;
    if file_name.contains(['/', '\\', '"']) || file_name.len() > 200 {
        return Err("無効な画像の名前です".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.as_bytes())
        .map_err(|e| format!("画像を読み取れませんでした: {e}"))?;
    tauri::async_runtime::spawn_blocking(move || {
        let token = stored_token().ok_or("Notion に接続されていません")?;
        let body =
            serde_json::json!({ "filename": file_name, "content_type": content_type }).to_string();
        let created = request(&token, "POST", "/v1/file_uploads", Some(&body))?;
        let id = (created.status == 200)
            .then(|| serde_json::from_str::<serde_json::Value>(&created.body).ok())
            .flatten()
            .and_then(|v| v.get("id")?.as_str().map(str::to_string))
            .filter(|id| id.chars().all(|c| c.is_ascii_hexdigit() || c == '-'))
            .ok_or_else(|| format!("Notion に画像を送れませんでした（{}）", created.status))?;
        let dir = std::env::temp_dir().join(format!("versio-notion-{}", std::process::id()));
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let file = dir.join(format!("{id}.{ext}"));
        fs::write(&file, &bytes).map_err(|e| e.to_string())?;
        let sent = request_with(
            &token,
            "POST",
            &format!("/v1/file_uploads/{id}/send"),
            Payload::File {
                path: &file,
                content_type,
            },
        );
        let _ = fs::remove_file(&file);
        let sent = sent?;
        if sent.status != 200 {
            return Err(format!(
                "Notion に画像を送れませんでした（{}）",
                sent.status
            ));
        }
        Ok(id)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_only_page_block_and_search_endpoints() {
        let id = "1f2e3d4c-0000-4000-8000-1234567890ab";
        assert!(allowed("POST", "/v1/search"));
        assert!(allowed(
            "GET",
            &format!("/v1/blocks/{id}/children?page_size=100&start_cursor=abc")
        ));
        assert!(allowed("PATCH", &format!("/v1/blocks/{id}/children")));
        assert!(allowed("DELETE", &format!("/v1/blocks/{id}")));
        assert!(allowed("PATCH", &format!("/v1/pages/{id}")));
        assert!(allowed("POST", "/v1/pages"));
        for (method, path) in [
            ("DELETE", "/v1/pages/abc"),
            ("GET", "/v1/users"),
            ("POST", "/v1/databases/abc/query"),
            ("GET", "/v1/blocks/../users"),
            ("GET", "/v1/blocks/x y"),
            ("GET", "https://evil.example/v1/search"),
        ] {
            assert!(!allowed(method, path), "{method} {path}");
        }
    }

    /// Live check of the curl path (network): a bogus token must come back as 401, not a transport error.
    #[test]
    #[ignore]
    fn live_rejects_a_bogus_token() {
        let res = request("ntn_bogus", "GET", "/v1/users/me", None).unwrap();
        assert_eq!(res.status, 401, "{}", res.body);
        assert!(res.body.contains("unauthorized"), "{}", res.body);
    }

    #[test]
    fn quotes_curl_config_values() {
        assert_eq!(config_quote(r#"a"b\c"#), r#""a\"b\\c""#);
        assert_eq!(config_quote("x\ny"), r#""x\ny""#);
    }
}
