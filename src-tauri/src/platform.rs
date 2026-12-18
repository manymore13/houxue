use serde::Serialize;
use std::path::Path;
use tauri::Manager;

/// Workspace directory supplied via CLI (`--workspace <dir>` or positional directory
/// argument) when launching a dedicated window process.
#[derive(Debug, Default, Clone)]
pub struct StartupWorkspace(pub Option<String>);

/// Parses `--workspace <path>`, `--workspace=<path>`, or a bare existing directory
/// path from process arguments (skipping argv[0]).
pub fn parse_startup_workspace_from_args<I>(args: I) -> Option<String>
where
    I: IntoIterator<Item = String>,
{
    let mut iter = args.into_iter().skip(1);
    while let Some(arg) = iter.next() {
        if arg == "--workspace" {
            if let Some(val) = iter.next() {
                let trimmed = val.trim();
                if !trimmed.is_empty() {
                    return Some(trimmed.to_string());
                }
            }
            continue;
        }
        if let Some(val) = arg.strip_prefix("--workspace=") {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
            continue;
        }
        if !arg.starts_with('-') {
            let trimmed = arg.trim();
            if !trimmed.is_empty() && Path::new(trimmed).is_dir() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

pub const APP_WINDOW_TITLE: &str = "Houxue";

/// Formats the initial OS window title from an optional startup workspace path.
/// Places the project name first so Windows taskbar thumbnails remain readable.
pub fn format_window_title_for_workspace(workspace: Option<&str>) -> String {
    let Some(raw) = workspace else {
        return APP_WINDOW_TITLE.to_string();
    };
    let trimmed = raw.trim().trim_end_matches(['/', '\\']);
    if trimmed.is_empty() {
        return APP_WINDOW_TITLE.to_string();
    }
    let name = trimmed
        .rsplit(['/', '\\'])
        .find(|seg| !seg.is_empty())
        .unwrap_or("")
        .trim();
    if name.is_empty() {
        APP_WINDOW_TITLE.to_string()
    } else {
        format!("{name} - {APP_WINDOW_TITLE}")
    }
}

#[tauri::command]
pub fn get_startup_workspace(state: tauri::State<'_, StartupWorkspace>) -> Option<String> {
    state.0.clone()
}

/// Spawns a fresh isolated Houxue window process opened directly on `path`.
///
/// Using an independent OS process keeps every per-workspace subsystem (file
/// watcher, workspace search index, preview server, PTYs, large-file handles)
/// cleanly isolated without cross-window interference.
#[tauri::command]
pub async fn open_in_new_window(path: String) -> Result<(), String> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = path;
        return Err("Multi-window is not supported on mobile.".to_string());
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        tokio::task::spawn_blocking(move || open_in_new_window_sync(&path))
            .await
            .map_err(|e| format!("Failed to launch new window task: {e}"))?
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn open_in_new_window_sync(path: &str) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() || !Path::new(trimmed).is_dir() {
        return Err(format!("Workspace directory does not exist: {trimmed}"));
    }
    let exe = std::env::current_exe()
        .map_err(|e| format!("Failed to locate application executable: {e}"))?;
    std::process::Command::new(exe)
        .arg("--workspace")
        .arg(trimmed)
        .spawn()
        .map_err(|e| format!("Failed to launch new window: {e}"))?;
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformInfo {
    pub os: String,
    pub kind: String,
    pub supports_local_pty: bool,
    pub supports_terminal: bool,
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
        supports_terminal: true,
        supports_native_updater: is_desktop,
        supports_system_trash: is_desktop,
        supports_window_controls: is_desktop,
        managed_workspaces_dir,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_workspace_flag_separate_arg() {
        let args = vec![
            "houxue.exe".to_string(),
            "--workspace".to_string(),
            r"D:\dev\IDER".to_string(),
        ];
        assert_eq!(
            parse_startup_workspace_from_args(args),
            Some(r"D:\dev\IDER".to_string())
        );
    }

    #[test]
    fn parses_workspace_flag_equals_form() {
        let args = vec![
            "houxue.exe".to_string(),
            "--workspace=/tmp/my project".to_string(),
        ];
        assert_eq!(
            parse_startup_workspace_from_args(args),
            Some("/tmp/my project".to_string())
        );
    }

    #[test]
    fn parses_positional_existing_directory() {
        let dir = std::env::temp_dir().to_string_lossy().to_string();
        let args = vec!["houxue.exe".to_string(), dir.clone()];
        assert_eq!(parse_startup_workspace_from_args(args), Some(dir));
    }

    #[test]
    fn ignores_unknown_flags_and_missing_paths() {
        let args = vec![
            "houxue.exe".to_string(),
            "--devtools".to_string(),
            "nonexistent-dir-xyz-999999".to_string(),
        ];
        assert_eq!(parse_startup_workspace_from_args(args), None);
    }

    #[test]
    fn formats_window_title_for_workspace() {
        assert_eq!(format_window_title_for_workspace(None), "Houxue");
        assert_eq!(format_window_title_for_workspace(Some("   ")), "Houxue");
        assert_eq!(
            format_window_title_for_workspace(Some(r"D:\dev\IDER")),
            "IDER - Houxue"
        );
        assert_eq!(
            format_window_title_for_workspace(Some(r"D:\dev\IDER\")),
            "IDER - Houxue"
        );
        assert_eq!(
            format_window_title_for_workspace(Some("/home/user/notes/")),
            "notes - Houxue"
        );
        assert_eq!(
            format_window_title_for_workspace(Some(r"D:\")),
            "D: - Houxue"
        );
        assert_eq!(format_window_title_for_workspace(Some("/")), "Houxue");
    }
}
