use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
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
    pub preview_centered: bool,
}

fn session_file_path() -> Result<PathBuf, String> {
    let base = dirs::config_dir().ok_or("无法定位系统配置目录")?;
    Ok(base.join("com.ider.app").join("session.json"))
}

#[tauri::command]
pub fn load_session() -> Result<Option<SessionState>, String> {
    let path = session_file_path()?;
    if !path.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(&path).map_err(|e| format!("读取会话失败: {e}"))?;
    match serde_json::from_str::<SessionState>(&raw) {
        Ok(state) => Ok(Some(state)),
        Err(_) => Ok(None),
    }
}

#[tauri::command]
pub fn save_session(state: SessionState) -> Result<(), String> {
    let path = session_file_path()?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建配置目录失败: {e}"))?;
    }
    let json = serde_json::to_string_pretty(&state).map_err(|e| format!("序列化会话失败: {e}"))?;
    fs::write(&path, json).map_err(|e| format!("写入会话失败: {e}"))
}
