use serde::Serialize;
use tauri::Manager;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformInfo {
    pub os: String,
    pub kind: String,
    pub supports_local_pty: bool,
    pub supports_native_updater: bool,
    pub supports_system_trash: bool,
    pub supports_window_controls: bool,
    pub managed_workspaces_dir: Option<String>,
}

#[tauri::command]
pub fn get_platform_info(app: tauri::AppHandle) -> PlatformInfo {
    let kind = if cfg!(target_os = "android") {
        "android"
    } else if cfg!(target_os = "ios") {
        "ios"
    } else {
        "desktop"
    };

    let is_desktop = cfg!(desktop);
    let managed_workspaces_dir = app
        .path()
        .app_data_dir()
        .ok()
        .map(|p| p.join("workspaces").to_string_lossy().to_string());

    PlatformInfo {
        os: std::env::consts::OS.to_string(),
        kind: kind.to_string(),
        supports_local_pty: is_desktop,
        supports_native_updater: is_desktop,
        supports_system_trash: is_desktop,
        supports_window_controls: is_desktop,
        managed_workspaces_dir,
    }
}
