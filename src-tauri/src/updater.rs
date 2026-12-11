use serde::Serialize;
#[cfg(desktop)]
use std::sync::atomic::{AtomicU64, Ordering};
#[cfg(desktop)]
use std::sync::Arc;
use tauri::{AppHandle, State};
#[cfg(desktop)]
use tauri::Emitter;
#[cfg(desktop)]
use tauri_plugin_updater::{Update, UpdaterExt};
#[cfg(desktop)]
use tokio::sync::Mutex;
use url::Url;

pub const DEFAULT_UPDATE_ENDPOINT: &str =
    "https://github.com/manymore13/houxue/releases/latest/download/latest.json";
pub const RELEASES_BASE_URL: &str = "https://github.com/manymore13/houxue/releases";
/// Stable machine-readable prefix for "this build has no signing key".
///
/// A desktop build without a configured updater pubkey cannot verify or install
/// an OTA package, but it can still tell the user that a newer release exists.
/// The UI matches this token and falls back to the public GitHub Releases API
/// instead of showing a raw error.
pub const ERR_UPDATER_NOT_CONFIGURED: &str = "UPDATER_NOT_CONFIGURED";
#[cfg(desktop)]
const PLACEHOLDER_PUBKEY: &str = "REPLACE_WITH_YOUR_TAURI_UPDATER_PUBLIC_KEY";

#[cfg(desktop)]
#[derive(Default)]
pub struct PendingUpdateState {
    pending: Mutex<Option<Update>>,
}

#[cfg(not(desktop))]
#[derive(Default)]
pub struct PendingUpdateState;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub available: bool,
    pub current_version: String,
    pub version: Option<String>,
    pub date: Option<String>,
    pub body: Option<String>,
    pub release_url: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgressEvent {
    pub downloaded: u64,
    pub total: Option<u64>,
    pub percent: Option<f64>,
}

/// Normalizes an optional user-configured mirror/proxy prefix and prepends it to `original_url`.
/// Example: prefix `"https://ghfast.top"` + `"https://github.com/..."`
/// -> `"https://ghfast.top/https://github.com/..."`.
pub fn apply_mirror_prefix(original_url: &str, mirror_prefix: &str) -> Result<Url, String> {
    let trimmed = mirror_prefix.trim();
    if trimmed.is_empty() {
        return Url::parse(original_url)
            .map_err(|e| format!("Invalid update URL '{original_url}': {e}"));
    }

    if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
        return Err(
            "Update mirror prefix must start with http:// or https://".to_string(),
        );
    }

    let normalized_prefix = format!("{}/", trimmed.trim_end_matches('/'));
    if original_url.starts_with(&normalized_prefix) {
        return Url::parse(original_url)
            .map_err(|e| format!("Invalid update URL '{original_url}': {e}"));
    }

    let combined = format!("{normalized_prefix}{original_url}");
    Url::parse(&combined).map_err(|e| format!("Invalid mirrored update URL '{combined}': {e}"))
}

fn release_url_for_version(version: Option<&str>) -> String {
    match version {
        Some(v) if !v.trim().is_empty() => {
            let clean = v.trim().trim_start_matches('v');
            format!("{RELEASES_BASE_URL}/tag/v{clean}")
        }
        _ => format!("{RELEASES_BASE_URL}/latest"),
    }
}

#[cfg(desktop)]
fn is_placeholder_pubkey(app: &AppHandle) -> bool {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|v| v.get("pubkey"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim().is_empty() || s.trim() == PLACEHOLDER_PUBKEY)
        .unwrap_or(true)
}

#[cfg(desktop)]
#[tauri::command]
pub async fn updater_check(
    app: AppHandle,
    state: State<'_, PendingUpdateState>,
    mirror_prefix: Option<String>,
) -> Result<UpdateCheckResult, String> {
    let current_version = app.package_info().version.to_string();
    let prefix = mirror_prefix.unwrap_or_default();
    let endpoint = apply_mirror_prefix(DEFAULT_UPDATE_ENDPOINT, &prefix)?;

    let mut builder = app
        .updater_builder()
        .endpoints(vec![endpoint])
        .map_err(|e| format!("Failed to configure updater endpoint: {e}"))?;

    if is_placeholder_pubkey(&app) {
        // Still allow checking latest.json version metadata? tauri-plugin-updater parses pubkey
        // when building the updater, so surface a clear message instead of a raw base64 error.
        return Err(format!(
            "{ERR_UPDATER_NOT_CONFIGURED}: Updater signing public key is not configured yet (developer/fork build). You can still download releases manually from GitHub."
        ));
    }

    builder = builder.timeout(std::time::Duration::from_secs(20));

    let updater = builder
        .build()
        .map_err(|e| format!("Failed to initialize updater: {e}"))?;

    let maybe_update = updater
        .check()
        .await
        .map_err(|e| format!("Failed to check for updates: {e}"))?;

    match maybe_update {
        Some(mut update) => {
            if !prefix.trim().is_empty() {
                let mirrored_download =
                    apply_mirror_prefix(update.download_url.as_str(), &prefix)?;
                update.download_url = mirrored_download;
            }

            let version = update.version.clone();
            let date = update.date.map(|d| d.to_string());
            let body = update.body.clone();
            let release_url = release_url_for_version(Some(&version));

            let mut guard = state.pending.lock().await;
            *guard = Some(update);

            Ok(UpdateCheckResult {
                available: true,
                current_version,
                version: Some(version),
                date,
                body,
                release_url,
            })
        }
        None => {
            let mut guard = state.pending.lock().await;
            *guard = None;

            Ok(UpdateCheckResult {
                available: false,
                current_version,
                version: None,
                date: None,
                body: None,
                release_url: release_url_for_version(None),
            })
        }
    }
}

#[cfg(not(desktop))]
#[tauri::command]
pub async fn updater_check(
    app: AppHandle,
    _state: State<'_, PendingUpdateState>,
    _mirror_prefix: Option<String>,
) -> Result<UpdateCheckResult, String> {
    let current_version = app.package_info().version.to_string();
    Ok(UpdateCheckResult {
        available: false,
        current_version,
        version: None,
        date: None,
        body: None,
        release_url: release_url_for_version(None),
    })
}

#[cfg(desktop)]
#[tauri::command]
pub async fn updater_install(
    app: AppHandle,
    state: State<'_, PendingUpdateState>,
) -> Result<(), String> {
    let guard = state.pending.lock().await;
    let update = guard
        .as_ref()
        .ok_or_else(|| "No pending update available. Please check for updates first.".to_string())?;

    let downloaded = Arc::new(AtomicU64::new(0));
    let app_for_progress = app.clone();
    let downloaded_for_progress = Arc::clone(&downloaded);
    let app_for_finish = app.clone();

    update
        .download_and_install(
            move |chunk_length, content_length| {
                let prev = downloaded_for_progress.fetch_add(chunk_length as u64, Ordering::Relaxed);
                let total_downloaded = prev + chunk_length as u64;
                let percent = content_length.and_then(|total| {
                    if total > 0 {
                        Some(((total_downloaded as f64 / total as f64) * 100.0).min(100.0))
                    } else {
                        None
                    }
                });
                let _ = app_for_progress.emit(
                    "updater:progress",
                    UpdateProgressEvent {
                        downloaded: total_downloaded,
                        total: content_length,
                        percent,
                    },
                );
            },
            move || {
                let _ = app_for_finish.emit("updater:finished", ());
            },
        )
        .await
        .map_err(|e| format!("Failed to download or install update: {e}"))?;

    drop(guard);

    // On macOS / Linux (or MSI), restart the application to apply the update.
    // On Windows NSIS passive mode, the installer typically exits the app automatically.
    app.restart();
}

#[cfg(not(desktop))]
#[tauri::command]
pub async fn updater_install(
    _app: AppHandle,
    _state: State<'_, PendingUpdateState>,
) -> Result<(), String> {
    Err("移动端暂不支持应用内自动安装，请从 GitHub Releases 下载安装包".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn apply_mirror_prefix_empty_returns_original() {
        let url = apply_mirror_prefix(DEFAULT_UPDATE_ENDPOINT, "").unwrap();
        assert_eq!(url.as_str(), DEFAULT_UPDATE_ENDPOINT);

        let url_ws = apply_mirror_prefix(DEFAULT_UPDATE_ENDPOINT, "   ").unwrap();
        assert_eq!(url_ws.as_str(), DEFAULT_UPDATE_ENDPOINT);
    }

    #[test]
    fn apply_mirror_prefix_normalizes_trailing_slash() {
        let url1 = apply_mirror_prefix(DEFAULT_UPDATE_ENDPOINT, "https://ghfast.top").unwrap();
        let url2 = apply_mirror_prefix(DEFAULT_UPDATE_ENDPOINT, "https://ghfast.top///").unwrap();
        let expected = format!("https://ghfast.top/{DEFAULT_UPDATE_ENDPOINT}");
        assert_eq!(url1.as_str(), expected);
        assert_eq!(url2.as_str(), expected);
    }

    #[test]
    fn apply_mirror_prefix_avoids_double_prefix() {
        let already = format!("https://ghfast.top/{DEFAULT_UPDATE_ENDPOINT}");
        let url = apply_mirror_prefix(&already, "https://ghfast.top/").unwrap();
        assert_eq!(url.as_str(), already);
    }

    #[test]
    fn apply_mirror_prefix_rejects_non_http_scheme() {
        let err = apply_mirror_prefix(DEFAULT_UPDATE_ENDPOINT, "ghfast.top").unwrap_err();
        assert!(err.contains("http://") || err.contains("https://"));
    }

    #[test]
    fn release_url_formats_tag_cleanly() {
        assert_eq!(
            release_url_for_version(Some("0.2.0")),
            "https://github.com/manymore13/houxue/releases/tag/v0.2.0"
        );
        assert_eq!(
            release_url_for_version(Some("v0.2.0")),
            "https://github.com/manymore13/houxue/releases/tag/v0.2.0"
        );
        assert_eq!(
            release_url_for_version(None),
            "https://github.com/manymore13/houxue/releases/latest"
        );
    }
}
