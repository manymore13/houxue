use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::Manager;
use url::Url;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct GitCredentialRecord {
    host: String,
    username: String,
    token: String,
    updated_at: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitCredentialSummary {
    pub host: String,
    pub username: String,
    pub token_preview: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitIdentity {
    pub name: String,
    pub email: String,
}

fn now_epoch_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

pub(crate) fn credentials_file_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    config_file_path(app, "git_credentials.json")
}

pub(crate) fn identity_file_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    config_file_path(app, "git_identity.json")
}

fn config_file_path(app: &tauri::AppHandle, filename: &str) -> Result<PathBuf, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        if let Some(base) = dirs::config_dir() {
            return Ok(base.join("com.houxue.app").join(filename));
        }
    }
    let base = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("无法定位系统配置目录: {e}"))?;
    Ok(base.join(filename))
}

pub fn normalize_host(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("主机地址不能为空".to_string());
    }
    if trimmed.chars().any(char::is_whitespace) {
        return Err("主机地址不能包含空白字符".to_string());
    }

    let candidate = if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    };

    let parsed = Url::parse(&candidate).map_err(|_| format!("无效的主机地址或 URL: {trimmed}"))?;
    let host = parsed
        .host_str()
        .ok_or_else(|| format!("无法解析主机名: {trimmed}"))?
        .to_ascii_lowercase();

    if host.is_empty() {
        return Err("主机名不能为空".to_string());
    }

    match parsed.port() {
        Some(port) => Ok(format!("{host}:{port}")),
        None => Ok(host),
    }
}

pub fn mask_token(token: &str) -> String {
    let chars: Vec<char> = token.chars().collect();
    if chars.len() <= 8 {
        return "••••".to_string();
    }
    let head: String = chars[..4].iter().collect();
    let tail: String = chars[chars.len() - 4..].iter().collect();
    format!("{head}…{tail}")
}

fn to_summary(record: &GitCredentialRecord) -> GitCredentialSummary {
    GitCredentialSummary {
        host: record.host.clone(),
        username: record.username.clone(),
        token_preview: mask_token(&record.token),
        updated_at: record.updated_at,
    }
}

fn load_records_from_path(path: &Path) -> Result<Vec<GitCredentialRecord>, String> {
    if !path.exists() {
        return Ok(Vec::new());
    }
    let raw = fs::read_to_string(path).map_err(|e| format!("读取凭据文件失败: {e}"))?;
    if raw.trim().is_empty() {
        return Ok(Vec::new());
    }
    serde_json::from_str::<Vec<GitCredentialRecord>>(&raw)
        .map_err(|e| format!("解析凭据文件失败: {e}"))
}

fn save_records_to_path(path: &Path, records: &[GitCredentialRecord]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建配置目录失败: {e}"))?;
    }
    let json =
        serde_json::to_string_pretty(records).map_err(|e| format!("序列化凭据失败: {e}"))?;
    let tmp_path = path.with_extension("json.tmp");
    if fs::write(&tmp_path, &json).is_ok() {
        if fs::rename(&tmp_path, path).is_ok() {
            return Ok(());
        }
        let _ = fs::remove_file(&tmp_path);
    }
    fs::write(path, json).map_err(|e| format!("写入凭据失败: {e}"))
}

pub fn list_credentials_from_path(path: &Path) -> Result<Vec<GitCredentialSummary>, String> {
    let records = load_records_from_path(path)?;
    Ok(records.iter().map(to_summary).collect())
}

pub fn save_credential_to_path(
    path: &Path,
    host: &str,
    username: &str,
    token: &str,
) -> Result<GitCredentialSummary, String> {
    let norm_host = normalize_host(host)?;
    let clean_user = username.trim();
    if clean_user.is_empty() {
        return Err("用户名不能为空".to_string());
    }
    let clean_token = token.trim();
    if clean_token.is_empty() {
        return Err("Token / 密码不能为空".to_string());
    }

    let mut records = load_records_from_path(path).unwrap_or_default();
    let new_rec = GitCredentialRecord {
        host: norm_host.clone(),
        username: clean_user.to_string(),
        token: clean_token.to_string(),
        updated_at: now_epoch_secs(),
    };

    if let Some(existing) = records.iter_mut().find(|r| r.host == norm_host) {
        *existing = new_rec.clone();
    } else {
        records.push(new_rec.clone());
    }

    save_records_to_path(path, &records)?;
    Ok(to_summary(&new_rec))
}

pub fn delete_credential_from_path(path: &Path, host: &str) -> Result<(), String> {
    let norm_host = normalize_host(host)?;
    let mut records = load_records_from_path(path)?;
    let before = records.len();
    records.retain(|r| r.host != norm_host);
    if records.len() != before {
        save_records_to_path(path, &records)?;
    }
    Ok(())
}

pub fn resolve_credential_from_path(path: &Path, url_or_host: &str) -> Option<(String, String)> {
    let norm_host = normalize_host(url_or_host).ok()?;
    let records = load_records_from_path(path).ok()?;
    records
        .into_iter()
        .find(|r| r.host == norm_host)
        .map(|r| (r.username, r.token))
}

/// Process-wide credential file path.
///
/// Both git engines need it from places that have no `AppHandle` (libgit2 C
/// callbacks, spawned `git` processes), so the path is parked once at startup.
static CREDENTIALS_PATH: OnceLock<PathBuf> = OnceLock::new();

pub fn configure_credentials_path(path: PathBuf) {
    let _ = CREDENTIALS_PATH.set(path);
}

/// Resolves username + token for a repo URL, using the path configured above.
pub fn resolve_credential_for_url(url_or_host: &str) -> Option<(String, String)> {
    let path = CREDENTIALS_PATH.get()?;
    resolve_credential_from_path(path, url_or_host)
}

/// Embeds username / token into an HTTP(S) URL so a non-interactive `git clone`
/// can authenticate.
///
/// Returns `None` for SSH remotes (they use the agent, never a stored token) and
/// for URLs that cannot be parsed — callers then clone the plain URL.
pub fn with_credentials(raw_url: &str, username: &str, token: &str) -> Option<String> {
    if username.is_empty() || token.is_empty() {
        return None;
    }
    let mut parsed = Url::parse(raw_url.trim()).ok()?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return None;
    }
    parsed.set_username(username).ok()?;
    parsed.set_password(Some(token)).ok()?;
    Some(parsed.to_string())
}

/// Strips a secret from CLI output so a failing clone never echoes the token.
pub fn redact_secret(text: &str, secret: &str) -> String {
    if secret.is_empty() {
        return text.to_string();
    }
    let encoded: String = url::form_urlencoded::byte_serialize(secret.as_bytes()).collect();
    let mut out = text.replace(secret, "••••");
    if encoded != secret {
        out = out.replace(&encoded, "••••");
    }
    out
}

/// Extra guidance appended to clone failures when no credential is stored for
/// the host — the most common reason a private repository refuses to clone.
pub fn missing_credential_hint(url_or_host: &str) -> Option<String> {
    normalize_host(url_or_host).ok()?;
    if resolve_credential_for_url(url_or_host).is_some() {
        return None;
    }
    Some("该主机还没有保存访问令牌：打开 设置 → Git → Git Credentials 填入后重试".to_string())
}

#[tauri::command]
pub fn list_git_credentials(app: tauri::AppHandle) -> Result<Vec<GitCredentialSummary>, String> {
    let path = credentials_file_path(&app)?;
    list_credentials_from_path(&path)
}

#[tauri::command]
pub fn save_git_credential(
    app: tauri::AppHandle,
    host: String,
    username: String,
    token: String,
) -> Result<GitCredentialSummary, String> {
    let path = credentials_file_path(&app)?;
    save_credential_to_path(&path, &host, &username, &token)
}

#[tauri::command]
pub fn delete_git_credential(app: tauri::AppHandle, host: String) -> Result<(), String> {
    let path = credentials_file_path(&app)?;
    delete_credential_from_path(&path, &host)
}

pub fn load_identity_from_path(path: &Path) -> Result<Option<GitIdentity>, String> {
    if !path.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(path).map_err(|e| format!("读取 Git 作者配置失败: {e}"))?;
    if raw.trim().is_empty() {
        return Ok(None);
    }
    let identity = serde_json::from_str::<GitIdentity>(&raw)
        .map_err(|e| format!("解析 Git 作者配置失败: {e}"))?;
    if identity.name.trim().is_empty() || identity.email.trim().is_empty() {
        return Ok(None);
    }
    Ok(Some(identity))
}

pub fn save_identity_to_path(
    path: &Path,
    name: &str,
    email: &str,
) -> Result<GitIdentity, String> {
    let clean_name = name.trim();
    if clean_name.is_empty() {
        return Err("Git 作者名称 (Name) 不能为空".to_string());
    }
    let clean_email = email.trim();
    if clean_email.is_empty() {
        return Err("Git 作者邮箱 (Email) 不能为空".to_string());
    }

    let identity = GitIdentity {
        name: clean_name.to_string(),
        email: clean_email.to_string(),
    };
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建配置目录失败: {e}"))?;
    }
    let json = serde_json::to_string_pretty(&identity)
        .map_err(|e| format!("序列化 Git 作者配置失败: {e}"))?;
    let tmp_path = path.with_extension("json.tmp");
    if fs::write(&tmp_path, &json).is_ok() {
        if fs::rename(&tmp_path, path).is_ok() {
            return Ok(identity);
        }
        let _ = fs::remove_file(&tmp_path);
    }
    fs::write(path, json).map_err(|e| format!("写入 Git 作者配置失败: {e}"))?;
    Ok(identity)
}

#[tauri::command]
pub fn get_git_identity(app: tauri::AppHandle) -> Result<Option<GitIdentity>, String> {
    let path = identity_file_path(&app)?;
    load_identity_from_path(&path)
}

#[tauri::command]
pub fn save_git_identity(
    app: tauri::AppHandle,
    name: String,
    email: String,
) -> Result<GitIdentity, String> {
    let path = identity_file_path(&app)?;
    save_identity_to_path(&path, &name, &email)
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    fn temp_cred_path(label: &str) -> PathBuf {
        std::env::temp_dir()
            .join(format!("houxue-test-cred-{label}-{}", Uuid::new_v4()))
            .join("git_credentials.json")
    }

    #[test]
    fn normalizes_hosts_and_urls() {
        assert_eq!(normalize_host("GitHub.com").unwrap(), "github.com");
        assert_eq!(
            normalize_host("https://GitHub.com/manymore13/houxue.git").unwrap(),
            "github.com"
        );
        assert_eq!(
            normalize_host("http://GitLab.Local:8443/team/repo.git").unwrap(),
            "gitlab.local:8443"
        );
        assert_eq!(
            normalize_host("https://github.com:443/user/repo").unwrap(),
            "github.com"
        );
        assert!(normalize_host("").is_err());
        assert!(normalize_host("bad host").is_err());
    }

    #[test]
    fn masks_tokens_safely() {
        assert_eq!(mask_token("short"), "••••");
        assert_eq!(mask_token("12345678"), "••••");
        assert_eq!(mask_token("ghp_1234567890abcd"), "ghp_…abcd");
    }

    #[test]
    fn crud_and_resolve_round_trip() {
        let path = temp_cred_path("crud");
        assert!(list_credentials_from_path(&path).unwrap().is_empty());

        let saved = save_credential_to_path(
            &path,
            "https://github.com/manymore13/houxue.git",
            "alice",
            "ghp_secret_token_9988",
        )
        .unwrap();
        assert_eq!(saved.host, "github.com");
        assert_eq!(saved.username, "alice");
        assert_eq!(saved.token_preview, "ghp_…9988");

        // Upsert same host updates username/token
        let updated = save_credential_to_path(
            &path,
            "GITHUB.COM",
            "alice2",
            "ghp_updated_token_1122",
        )
        .unwrap();
        assert_eq!(updated.username, "alice2");
        assert_eq!(list_credentials_from_path(&path).unwrap().len(), 1);

        // Resolve by full repo URL
        assert_eq!(
            resolve_credential_from_path(&path, "https://github.com/other/repo.git"),
            Some(("alice2".to_string(), "ghp_updated_token_1122".to_string()))
        );
        assert_eq!(
            resolve_credential_from_path(&path, "https://gitee.com/other/repo.git"),
            None
        );

        delete_credential_from_path(&path, "github.com").unwrap();
        assert!(list_credentials_from_path(&path).unwrap().is_empty());

        let _ = fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn identity_crud_round_trip() {
        let path = temp_cred_path("identity").with_file_name("git_identity.json");
        assert_eq!(load_identity_from_path(&path).unwrap(), None);

        assert!(save_identity_to_path(&path, "   ", "a@example.com").is_err());
        assert!(save_identity_to_path(&path, "Alice", "   ").is_err());

        let saved = save_identity_to_path(&path, "  Alice  ", " alice@example.com ").unwrap();
        assert_eq!(
            saved,
            GitIdentity {
                name: "Alice".to_string(),
                email: "alice@example.com".to_string(),
            }
        );
        assert_eq!(load_identity_from_path(&path).unwrap(), Some(saved));

        let _ = fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn embeds_credentials_in_https_urls_only() {
        assert_eq!(
            with_credentials("https://gitee.com/user/repo.git", "alice", "tok-123").unwrap(),
            "https://alice:tok-123@gitee.com/user/repo.git"
        );
        // Existing credentials are replaced, not appended to.
        assert_eq!(
            with_credentials("https://old:secret@gitee.com/user/repo", "alice", "new").unwrap(),
            "https://alice:new@gitee.com/user/repo"
        );
        // Special characters in the token must not break URL parsing.
        assert_eq!(
            with_credentials("https://gitee.com/u/r.git", "alice", "a@b/c:d").unwrap(),
            "https://alice:a%40b%2Fc%3Ad@gitee.com/u/r.git"
        );
        // SSH remotes keep using the agent.
        assert_eq!(with_credentials("git@gitee.com:u/r.git", "alice", "tok"), None);
        assert_eq!(with_credentials("not a url", "alice", "tok"), None);
        assert_eq!(with_credentials("https://gitee.com/u/r.git", "", "tok"), None);
        assert_eq!(with_credentials("https://gitee.com/u/r.git", "alice", ""), None);
    }

    #[test]
    fn redacts_tokens_from_cli_output() {
        let output = "fatal: unable to access 'https://alice:tok-123@gitee.com/u/r.git/'";
        let redacted = redact_secret(output, "tok-123");
        assert!(!redacted.contains("tok-123"));
        assert!(redacted.contains("alice"));
        assert!(redacted.contains("gitee.com"));

        // Percent-encoded form is redacted too.
        let encoded_out = "https://alice:a%40b@gitee.com/u/r.git";
        assert!(!redact_secret(encoded_out, "a@b").contains("a%40b"));

        assert_eq!(redact_secret("plain text", ""), "plain text");
    }
}
