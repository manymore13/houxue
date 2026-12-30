use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Duration;
use tauri::Manager;
use uuid::Uuid;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SessionState {
    pub last_workspace: Option<String>,
    pub recent_workspaces: Vec<String>,
    pub open_tabs: Vec<String>,
    pub active_tab_path: Option<String>,
    pub left_width: f64,
    pub bottom_height: f64,
    pub left_open: bool,
    pub left_tab: String,
    pub bottom_open: bool,
    pub bottom_tab: String,
    pub markdown_mode: String,
    pub html_preview_mode: String,
    pub preview_centered: bool,
    pub theme: String,
    pub language: String,
    pub ui_font_family: String,
    pub ui_font_size: f64,
    pub editor_font_family: String,
    pub editor_font_size: f64,
    pub editor_line_height: f64,
    pub tab_size: u32,
    pub word_wrap: bool,
    pub show_line_numbers: bool,
    pub highlight_active_line: bool,
    pub auto_save_on_blur: bool,
    pub auto_save_delay_ms: u32,
    pub default_eol: String,
    pub power_save_mode: bool,
    pub keybindings: HashMap<String, String>,
    pub auto_check_updates: bool,
    pub update_mirror_prefix: String,
    pub skipped_update_version: Option<String>,
    pub project_open_mode: String,
    pub local_changes_view_mode: String,
}

impl Default for SessionState {
    fn default() -> Self {
        Self {
            last_workspace: None,
            recent_workspaces: Vec::new(),
            open_tabs: Vec::new(),
            active_tab_path: None,
            left_width: 240.0,
            bottom_height: 260.0,
            left_open: true,
            left_tab: "project".to_string(),
            bottom_open: false,
            bottom_tab: "git".to_string(),
            markdown_mode: "preview".to_string(),
            html_preview_mode: "preview".to_string(),
            preview_centered: false,
            theme: "intellij-light".to_string(),
            language: "en".to_string(),
            ui_font_family: "System UI".to_string(),
            ui_font_size: 12.0,
            editor_font_family: "JetBrains Mono".to_string(),
            editor_font_size: 13.0,
            editor_line_height: 1.2,
            tab_size: 2,
            word_wrap: true,
            show_line_numbers: true,
            highlight_active_line: true,
            auto_save_on_blur: true,
            auto_save_delay_ms: 1000,
            default_eol: "LF".to_string(),
            power_save_mode: false,
            keybindings: HashMap::new(),
            auto_check_updates: true,
            update_mirror_prefix: String::new(),
            skipped_update_version: None,
            project_open_mode: "ask".to_string(),
            local_changes_view_mode: "flat".to_string(),
        }
    }
}

fn session_file_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        if let Some(base) = dirs::config_dir() {
            return Ok(base.join("com.houxue.app").join("session.json"));
        }
    }
    let base = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("无法定位系统配置目录: {e}"))?;
    Ok(base.join("session.json"))
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn legacy_session_file_path() -> Option<PathBuf> {
    dirs::config_dir().map(|base| base.join("com.ider.app").join("session.json"))
}

pub fn load_session_from_path(path: &Path) -> Result<Option<SessionState>, String> {
    if !path.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(path).map_err(|e| format!("读取会话失败: {e}"))?;
    match serde_json::from_str::<SessionState>(&raw) {
        Ok(state) => Ok(Some(state)),
        Err(_) => Ok(None),
    }
}

pub fn save_session_to_path(path: &Path, state: &SessionState) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建配置目录失败: {e}"))?;
    }
    let json = serde_json::to_string_pretty(state).map_err(|e| format!("序列化会话失败: {e}"))?;
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("session.json");
    let tmp_path = path.with_file_name(format!("{file_name}.{}.tmp", Uuid::new_v4()));
    fs::write(&tmp_path, &json).map_err(|e| format!("写入临时会话文件失败: {e}"))?;

    // Retry briefly on Windows sharing violations when another window reads/writes concurrently.
    let mut last_err = None;
    for attempt in 0..5 {
        match fs::rename(&tmp_path, path) {
            Ok(()) => return Ok(()),
            Err(e) => {
                last_err = Some(e);
                if attempt < 4 {
                    thread::sleep(Duration::from_millis(15));
                }
            }
        }
    }

    let _ = fs::remove_file(&tmp_path);
    Err(format!(
        "原子替换会话文件失败: {}",
        last_err
            .map(|e| e.to_string())
            .unwrap_or_else(|| "unknown error".to_string())
    ))
}

#[tauri::command]
pub fn load_session(app: tauri::AppHandle) -> Result<Option<SessionState>, String> {
    let path = session_file_path(&app)?;
    if path.exists() {
        return load_session_from_path(&path);
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    if let Some(legacy_path) = legacy_session_file_path() {
        if let Ok(Some(state)) = load_session_from_path(&legacy_path) {
            let _ = save_session_to_path(&path, &state);
            return Ok(Some(state));
        }
    }
    Ok(None)
}

#[tauri::command]
pub fn save_session(app: tauri::AppHandle, state: SessionState) -> Result<(), String> {
    let path = session_file_path(&app)?;
    save_session_to_path(&path, &state)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_session_path(label: &str) -> PathBuf {
        std::env::temp_dir()
            .join(format!("houxue-test-session-{label}-{}", Uuid::new_v4()))
            .join("session.json")
    }

    #[test]
    fn round_trips_session_with_chinese_paths() {
        let path = temp_session_path("roundtrip");
        let state = SessionState {
            last_workspace: Some(r"D:\文档\我的项目".to_string()),
            recent_workspaces: vec![r"D:\文档\我的项目".to_string()],
            open_tabs: vec![r"D:\文档\我的项目\笔记 01.md".to_string()],
            active_tab_path: Some(r"D:\文档\我的项目\笔记 01.md".to_string()),
            left_width: 280.0,
            bottom_height: 300.0,
            left_open: true,
            left_tab: "outline".to_string(),
            bottom_open: true,
            bottom_tab: "terminal".to_string(),
            markdown_mode: "preview".to_string(),
            html_preview_mode: "edit".to_string(),
            preview_centered: false,
            theme: "darcula".to_string(),
            language: "zh-CN".to_string(),
            ui_font_family: "Segoe UI".to_string(),
            ui_font_size: 14.0,
            editor_font_family: "Cascadia Mono".to_string(),
            editor_font_size: 15.0,
            editor_line_height: 1.4,
            tab_size: 4,
            word_wrap: false,
            show_line_numbers: false,
            highlight_active_line: false,
            auto_save_on_blur: false,
            auto_save_delay_ms: 2000,
            default_eol: "CRLF".to_string(),
            power_save_mode: true,
            keybindings: HashMap::from([("settings".to_string(), "Ctrl+,".to_string())]),
            auto_check_updates: false,
            update_mirror_prefix: "https://ghfast.top/".to_string(),
            skipped_update_version: Some("0.2.0".to_string()),
            project_open_mode: "new-window".to_string(),
            local_changes_view_mode: "tree".to_string(),
        };

        save_session_to_path(&path, &state).expect("save should succeed");
        let loaded = load_session_from_path(&path)
            .expect("load should succeed")
            .expect("session should exist");
        assert_eq!(loaded, state);

        let _ = fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn handles_missing_corrupt_and_partial_session_files() {
        let path = temp_session_path("edge");
        assert_eq!(load_session_from_path(&path).unwrap(), None);

        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, "{not valid json").unwrap();
        assert_eq!(load_session_from_path(&path).unwrap(), None);

        fs::write(&path, r#"{"lastWorkspace": "C:\\demo"}"#).unwrap();
        let partial = load_session_from_path(&path).unwrap().unwrap();
        assert_eq!(partial.last_workspace.as_deref(), Some(r"C:\demo"));
        assert_eq!(partial.left_width, 240.0);
        assert_eq!(partial.markdown_mode, "preview");
        assert_eq!(partial.html_preview_mode, "preview");
        assert!(partial.auto_check_updates);
        assert_eq!(partial.update_mirror_prefix, "");
        assert_eq!(partial.skipped_update_version, None);
        assert_eq!(partial.ui_font_family, "System UI");
        assert_eq!(partial.ui_font_size, 12.0);
        assert_eq!(partial.language, "en");
        assert_eq!(partial.local_changes_view_mode, "flat");

        let _ = fs::remove_dir_all(path.parent().unwrap());
    }
}
