use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const LARGE_FILE_THRESHOLD: u64 = 2 * 1024 * 1024; // 2 MB
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Clone, Default)]
pub struct SelfWriteGuard {
    inner: Arc<Mutex<HashMap<PathBuf, Instant>>>,
}

impl SelfWriteGuard {
    pub fn mark_written(&self, path: &Path) {
        let key = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
        if let Ok(mut map) = self.inner.lock() {
            let now = Instant::now();
            map.retain(|_, ts| now.duration_since(*ts) < Duration::from_secs(5));
            map.insert(key, now);
        }
    }

    pub fn is_recent_self_write(&self, path: &Path) -> bool {
        let key = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
        if let Ok(map) = self.inner.lock() {
            if let Some(ts) = map.get(&key) {
                return Instant::now().duration_since(*ts) < Duration::from_millis(1200);
            }
        }
        false
    }
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileNode {
    pub name: String,
    pub path: String,
    pub relative_path: String,
    pub is_dir: bool,
    pub size: u64,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileContentPayload {
    pub path: String,
    pub content: String,
    pub is_large: bool,
    pub is_binary: bool,
    pub is_image: bool,
    pub image_data_url: Option<String>,
    pub size: u64,
    pub eol: String,
}

fn to_relative(full: &Path, root: &Path) -> String {
    match full.strip_prefix(root) {
        Ok(rel) => rel.to_string_lossy().replace('\\', "/"),
        Err(_) => full.to_string_lossy().replace('\\', "/"),
    }
}

fn is_image_ext(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    matches!(
        ext.as_str(),
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "svg" | "bmp" | "ico"
    )
}

fn mime_for_ext(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        _ => "application/octet-stream",
    }
}

#[tauri::command]
pub fn read_dir(path: String, root: String) -> Result<Vec<FileNode>, String> {
    let dir_path = PathBuf::from(&path);
    let root_path = PathBuf::from(&root);
    let entries = fs::read_dir(&dir_path).map_err(|e| format!("读取目录失败: {e}"))?;

    let mut nodes = Vec::new();
    for entry in entries.flatten() {
        let file_name = entry.file_name().to_string_lossy().to_string();
        // Hide .git folder internals from tree UI while keeping normal dotfiles like .gitignore
        if file_name == ".git" || file_name == "node_modules" || file_name == "target" {
            continue;
        }
        let full_path = entry.path();
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        nodes.push(FileNode {
            name: file_name,
            path: full_path.to_string_lossy().to_string(),
            relative_path: to_relative(&full_path, &root_path),
            is_dir: meta.is_dir(),
            size: if meta.is_dir() { 0 } else { meta.len() },
        });
    }

    nodes.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });

    Ok(nodes)
}

#[tauri::command]
pub fn read_file(path: String) -> Result<FileContentPayload, String> {
    let file_path = PathBuf::from(&path);
    let meta = fs::metadata(&file_path).map_err(|e| format!("读取文件信息失败: {e}"))?;
    let size = meta.len();

    if is_image_ext(&file_path) {
        let bytes = fs::read(&file_path).map_err(|e| format!("读取图片失败: {e}"))?;
        let mime = mime_for_ext(&file_path);
        let b64 = STANDARD.encode(&bytes);
        return Ok(FileContentPayload {
            path,
            content: String::new(),
            is_large: size > LARGE_FILE_THRESHOLD,
            is_binary: true,
            is_image: true,
            image_data_url: Some(format!("data:{mime};base64,{b64}")),
            size,
            eol: "LF".to_string(),
        });
    }

    let bytes = fs::read(&file_path).map_err(|e| format!("读取文件失败: {e}"))?;
    let probe_len = bytes.len().min(8192);
    if bytes[..probe_len].contains(&0) {
        return Ok(FileContentPayload {
            path,
            content: String::new(),
            is_large: size > LARGE_FILE_THRESHOLD,
            is_binary: true,
            is_image: false,
            image_data_url: None,
            size,
            eol: "LF".to_string(),
        });
    }

    let text = String::from_utf8_lossy(&bytes).to_string();
    let eol = if text.contains("\r\n") { "CRLF" } else { "LF" };

    Ok(FileContentPayload {
        path,
        content: text,
        is_large: size > LARGE_FILE_THRESHOLD,
        is_binary: false,
        is_image: false,
        image_data_url: None,
        size,
        eol: eol.to_string(),
    })
}

#[tauri::command]
pub fn write_file(
    path: String,
    content: String,
    guard: tauri::State<'_, SelfWriteGuard>,
) -> Result<(), String> {
    let file_path = PathBuf::from(&path);
    if let Some(parent) = file_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?;
    }
    guard.mark_written(&file_path);
    fs::write(&file_path, content.as_bytes()).map_err(|e| format!("写入文件失败: {e}"))?;
    guard.mark_written(&file_path);
    Ok(())
}

#[tauri::command]
pub fn save_pasted_image(
    doc_path: String,
    base64_png: String,
    guard: tauri::State<'_, SelfWriteGuard>,
) -> Result<String, String> {
    let doc = PathBuf::from(&doc_path);
    let parent = doc.parent().ok_or("无效的文档路径")?;
    let assets_dir = parent.join("assets");
    fs::create_dir_all(&assets_dir).map_err(|e| format!("创建 assets 目录失败: {e}"))?;

    let stem = doc
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("image")
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '-' })
        .collect::<String>();

    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let filename = format!("{stem}-{ts}.png");
    let target = assets_dir.join(&filename);

    let b64_clean = base64_png
        .split_once(',')
        .map(|(_, data)| data)
        .unwrap_or(&base64_png);
    let decoded = STANDARD
        .decode(b64_clean.trim())
        .map_err(|e| format!("解码图片数据失败: {e}"))?;

    guard.mark_written(&target);
    fs::write(&target, decoded).map_err(|e| format!("保存图片失败: {e}"))?;
    Ok(format!("assets/{filename}"))
}

#[tauri::command]
pub fn create_entry(
    parent_dir: String,
    name: String,
    is_dir: bool,
    guard: tauri::State<'_, SelfWriteGuard>,
) -> Result<String, String> {
    let parent = PathBuf::from(&parent_dir);
    let target = parent.join(&name);
    if target.exists() {
        return Err(format!("目标已存在: {name}"));
    }
    if is_dir {
        fs::create_dir_all(&target).map_err(|e| format!("创建文件夹失败: {e}"))?;
    } else {
        if let Some(p) = target.parent() {
            fs::create_dir_all(p).map_err(|e| format!("创建父目录失败: {e}"))?;
        }
        guard.mark_written(&target);
        fs::write(&target, b"").map_err(|e| format!("创建文件失败: {e}"))?;
    }
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
pub fn rename_entry(old_path: String, new_name: String) -> Result<String, String> {
    let old = PathBuf::from(&old_path);
    let parent = old.parent().ok_or("无效的路径")?;
    let target = parent.join(&new_name);
    if target.exists() {
        return Err(format!("目标名称已存在: {new_name}"));
    }
    fs::rename(&old, &target).map_err(|e| format!("重命名失败: {e}"))?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
pub fn trash_entry(path: String) -> Result<(), String> {
    trash::delete(&path).map_err(|e| format!("移入回收站失败: {e}"))
}

#[tauri::command]
pub fn reveal_in_explorer(path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("explorer")
            .arg(format!("/select,{}", path.replace('/', "\\")))
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("无法打开资源管理器: {e}"))?;
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = path;
    }
    Ok(())
}
