use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const LARGE_FILE_THRESHOLD: u64 = 2 * 1024 * 1024; // 2 MB (lightweight editable mode)
const VIRTUAL_FILE_THRESHOLD: u64 = 10 * 1024 * 1024; // 10 MB (read-only virtual streaming mode)
const MAX_IMAGE_FILE_BYTES: u64 = 20 * 1024 * 1024; // 20 MB image preview cap
const BINARY_PROBE_BYTES: usize = 8192;
#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn strip_windows_verbatim(s: &str) -> String {
    if let Some(unc) = s.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{unc}")
    } else if let Some(rest) = s.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        s.to_string()
    }
}

pub(crate) fn normalize_path_key(path: &Path) -> String {
    let resolved = fs::canonicalize(path).unwrap_or_else(|_| {
        if let (Some(parent), Some(name)) = (path.parent(), path.file_name()) {
            if let Ok(canon_parent) = fs::canonicalize(parent) {
                return canon_parent.join(name);
            }
        }
        path.to_path_buf()
    });
    let raw = strip_windows_verbatim(&resolved.to_string_lossy());
    #[cfg(target_os = "windows")]
    {
        raw.replace('/', "\\").to_lowercase()
    }
    #[cfg(not(target_os = "windows"))]
    {
        raw
    }
}

#[derive(Clone, Default)]
pub struct SelfWriteGuard {
    inner: Arc<Mutex<HashMap<String, Instant>>>,
}

impl SelfWriteGuard {
    pub fn mark_written(&self, path: &Path) {
        let key = normalize_path_key(path);
        if let Ok(mut map) = self.inner.lock() {
            let now = Instant::now();
            map.retain(|_, ts| now.saturating_duration_since(*ts) < Duration::from_secs(5));
            map.insert(key, now);
        }
    }

    pub fn is_recent_self_write(&self, path: &Path) -> bool {
        let key = normalize_path_key(path);
        if let Ok(map) = self.inner.lock() {
            if let Some(ts) = map.get(&key) {
                return Instant::now().saturating_duration_since(*ts)
                    < Duration::from_millis(1200);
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
    #[serde(default)]
    pub is_virtual: bool,
    pub is_binary: bool,
    pub is_image: bool,
    pub image_data_url: Option<String>,
    pub size: u64,
    pub eol: String,
}

fn to_relative(full: &Path, root: &Path) -> String {
    if let Ok(rel) = full.strip_prefix(root) {
        return rel.to_string_lossy().replace('\\', "/");
    }
    let full_norm = strip_windows_verbatim(&full.to_string_lossy()).replace('\\', "/");
    #[cfg(target_os = "windows")]
    {
        let root_norm = strip_windows_verbatim(&root.to_string_lossy())
            .replace('\\', "/")
            .trim_end_matches('/')
            .to_string();
        let full_lower = full_norm.to_lowercase();
        let root_lower = root_norm.to_lowercase();
        if let Some(rest) = full_lower.strip_prefix(&root_lower) {
            if rest.is_empty() || rest.starts_with('/') {
                let offset = root_norm.len();
                return full_norm[offset..].trim_start_matches('/').to_string();
            }
        }
    }
    full_norm
}

fn validate_entry_name(name: &str) -> Result<&str, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        return Err("名称不能为空或为保留路径".to_string());
    }
    if trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains('\0')
        || trimmed
            .chars()
            .any(|c| matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*'))
    {
        return Err(format!("名称包含非法字符: {trimmed}"));
    }
    if trimmed.ends_with('.') || trimmed.ends_with(' ') {
        return Err("名称不能以空格或点号结尾".to_string());
    }
    Ok(trimmed)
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

pub fn read_dir_sync(path: String, root: String) -> Result<Vec<FileNode>, String> {
    let dir_path = PathBuf::from(&path);
    let root_path = PathBuf::from(&root);
    let entries = fs::read_dir(&dir_path).map_err(|e| format!("读取目录失败: {e}"))?;

    let mut nodes = Vec::new();
    for entry in entries.flatten() {
        let file_name = entry.file_name().to_string_lossy().to_string();
        // Hide .git folder internals from tree UI while keeping normal dotfiles like .gitignore
        // Heavy dirs (node_modules, target) remain visible with excluded styling; read_dir is lazy.
        if file_name == ".git" {
            continue;
        }
        let full_path = entry.path();
        let file_type = match entry.file_type() {
            Ok(ft) => ft,
            Err(_) => continue,
        };
        let meta = if file_type.is_symlink() {
            // Resolve symlink target; skip broken symlinks safely without panicking
            match fs::metadata(&full_path) {
                Ok(m) => m,
                Err(_) => continue,
            }
        } else {
            match entry.metadata() {
                Ok(m) => m,
                Err(_) => continue,
            }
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

/// Reads a directory on a blocking thread.
///
/// A `read_dir` over a slow or disconnected network share can take seconds;
/// running it directly would block the IPC thread and freeze the window.
#[tauri::command]
pub async fn read_dir(path: String, root: String) -> Result<Vec<FileNode>, String> {
    tokio::task::spawn_blocking(move || read_dir_sync(path, root))
        .await
        .map_err(|e| format!("读取目录任务异常: {e}"))?
}

/// Structural fingerprint of a directory.
///
/// Adding, removing or renaming an entry bumps the directory mtime, while
/// editing a file's contents does not. That makes this a cheap way for the UI to
/// notice "the tree changed" without a full `read_dir` of every expanded folder —
/// the same trick a VFS uses to invalidate stale directory caches.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DirSignature {
    pub path: String,
    pub modified_ms: u64,
    pub exists: bool,
}

fn dir_signature_of(path: &str) -> DirSignature {
    match fs::metadata(path) {
        Ok(meta) if meta.is_dir() => DirSignature {
            path: path.to_string(),
            modified_ms: meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0),
            exists: true,
        },
        _ => DirSignature {
            path: path.to_string(),
            modified_ms: 0,
            exists: false,
        },
    }
}

pub fn dir_signatures_sync(paths: Vec<String>) -> Vec<DirSignature> {
    paths.iter().map(|p| dir_signature_of(p)).collect()
}

#[tauri::command]
pub async fn dir_signatures(paths: Vec<String>) -> Vec<DirSignature> {
    tokio::task::spawn_blocking(move || dir_signatures_sync(paths))
        .await
        .unwrap_or_default()
}

pub fn read_file_sync(path: String) -> Result<FileContentPayload, String> {
    let file_path = PathBuf::from(&path);
    let meta = fs::metadata(&file_path).map_err(|e| format!("读取文件信息失败: {e}"))?;
    if meta.is_dir() {
        return Err("不能以文件方式打开目录".to_string());
    }
    let size = meta.len();

    if is_image_ext(&file_path) {
        if size > MAX_IMAGE_FILE_BYTES {
            return Err(format!(
                "图片文件过大（{:.1} MB），超过 20 MB 预览上限",
                size as f64 / (1024.0 * 1024.0)
            ));
        }
        let bytes = fs::read(&file_path).map_err(|e| format!("读取图片失败: {e}"))?;
        let mime = mime_for_ext(&file_path);
        let b64 = STANDARD.encode(&bytes);
        return Ok(FileContentPayload {
            path,
            content: String::new(),
            is_large: size > LARGE_FILE_THRESHOLD,
            is_virtual: false,
            is_binary: true,
            is_image: true,
            image_data_url: Some(format!("data:{mime};base64,{b64}")),
            size,
            eol: "LF".to_string(),
        });
    }

    // Probe first 8 KB before loading entire file to prevent OOM on huge binary or virtual files
    let mut file = File::open(&file_path).map_err(|e| format!("读取文件失败: {e}"))?;
    let mut probe = vec![0u8; BINARY_PROBE_BYTES.min(size as usize)];
    let mut probe_read = 0usize;
    while probe_read < probe.len() {
        match file.read(&mut probe[probe_read..]) {
            Ok(0) => break,
            Ok(n) => probe_read += n,
            Err(e) => return Err(format!("读取文件失败: {e}")),
        }
    }
    probe.truncate(probe_read);

    if probe.contains(&0) {
        return Ok(FileContentPayload {
            path,
            content: String::new(),
            is_large: size > LARGE_FILE_THRESHOLD,
            is_virtual: false,
            is_binary: true,
            is_image: false,
            image_data_url: None,
            size,
            eol: "LF".to_string(),
        });
    }

    // Ultra-large text file (> 10 MB): hand off to streaming virtual viewer without loading into RAM
    if size > VIRTUAL_FILE_THRESHOLD {
        let eol = if probe.windows(2).any(|w| w == b"\r\n") {
            "CRLF"
        } else {
            "LF"
        };
        return Ok(FileContentPayload {
            path,
            content: String::new(),
            is_large: true,
            is_virtual: true,
            is_binary: false,
            is_image: false,
            image_data_url: None,
            size,
            eol: eol.to_string(),
        });
    }

    let mut bytes = Vec::with_capacity(size as usize);
    bytes.extend_from_slice(&probe);
    file.read_to_end(&mut bytes)
        .map_err(|e| format!("读取文件失败: {e}"))?;

    let text = String::from_utf8_lossy(&bytes).to_string();
    let eol = if text.contains("\r\n") { "CRLF" } else { "LF" };

    Ok(FileContentPayload {
        path,
        content: text,
        is_large: size > LARGE_FILE_THRESHOLD,
        is_virtual: false,
        is_binary: false,
        is_image: false,
        image_data_url: None,
        size,
        eol: eol.to_string(),
    })
}

#[tauri::command]
pub async fn read_file(path: String) -> Result<FileContentPayload, String> {
    tokio::task::spawn_blocking(move || read_file_sync(path))
        .await
        .map_err(|e| format!("读取文件任务异常: {e}"))?
}

pub fn write_file_inner(
    path: &str,
    content: &str,
    guard: &SelfWriteGuard,
) -> Result<(), String> {
    let file_path = PathBuf::from(path);
    if let Some(parent) = file_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?;
    }
    guard.mark_written(&file_path);
    fs::write(&file_path, content.as_bytes()).map_err(|e| format!("写入文件失败: {e}"))?;
    guard.mark_written(&file_path);
    Ok(())
}

#[tauri::command]
pub async fn write_file(
    path: String,
    content: String,
    guard: tauri::State<'_, SelfWriteGuard>,
) -> Result<(), String> {
    let guard = guard.inner().clone();
    tokio::task::spawn_blocking(move || write_file_inner(&path, &content, &guard))
        .await
        .map_err(|e| format!("写入文件任务异常: {e}"))?
}

pub fn save_pasted_image_inner(
    doc_path: &str,
    base64_png: &str,
    guard: &SelfWriteGuard,
) -> Result<String, String> {
    let doc = PathBuf::from(doc_path);
    let parent = doc.parent().ok_or("无效的文档路径")?;
    let assets_dir = parent.join("assets");
    fs::create_dir_all(&assets_dir).map_err(|e| format!("创建 assets 目录失败: {e}"))?;

    let raw_stem = doc
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("image")
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .collect::<String>();
    let stem = if raw_stem.is_empty() {
        "image".to_string()
    } else {
        raw_stem
    };

    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let mut filename = format!("{stem}-{ts}.png");
    let mut target = assets_dir.join(&filename);
    let mut counter = 1u32;
    while target.exists() {
        filename = format!("{stem}-{ts}-{counter}.png");
        target = assets_dir.join(&filename);
        counter += 1;
    }

    let b64_clean = base64_png
        .split_once(',')
        .map(|(_, data)| data)
        .unwrap_or(base64_png);
    let decoded = STANDARD
        .decode(b64_clean.trim())
        .map_err(|e| format!("解码图片数据失败: {e}"))?;

    guard.mark_written(&target);
    fs::write(&target, decoded).map_err(|e| format!("保存图片失败: {e}"))?;
    guard.mark_written(&target);
    Ok(format!("assets/{filename}"))
}

#[tauri::command]
pub async fn save_pasted_image(
    doc_path: String,
    base64_png: String,
    guard: tauri::State<'_, SelfWriteGuard>,
) -> Result<String, String> {
    let guard = guard.inner().clone();
    tokio::task::spawn_blocking(move || save_pasted_image_inner(&doc_path, &base64_png, &guard))
        .await
        .map_err(|e| format!("保存图片任务异常: {e}"))?
}

pub fn create_entry_inner(
    parent_dir: &str,
    name: &str,
    is_dir: bool,
    guard: &SelfWriteGuard,
) -> Result<String, String> {
    let clean_name = validate_entry_name(name)?;
    let parent = PathBuf::from(parent_dir);
    let target = parent.join(clean_name);
    if target.exists() {
        return Err(format!("目标已存在: {clean_name}"));
    }
    if is_dir {
        fs::create_dir_all(&target).map_err(|e| format!("创建文件夹失败: {e}"))?;
    } else {
        if let Some(p) = target.parent() {
            fs::create_dir_all(p).map_err(|e| format!("创建父目录失败: {e}"))?;
        }
        guard.mark_written(&target);
        fs::write(&target, b"").map_err(|e| format!("创建文件失败: {e}"))?;
        guard.mark_written(&target);
    }
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn create_entry(
    parent_dir: String,
    name: String,
    is_dir: bool,
    guard: tauri::State<'_, SelfWriteGuard>,
) -> Result<String, String> {
    let guard = guard.inner().clone();
    tokio::task::spawn_blocking(move || create_entry_inner(&parent_dir, &name, is_dir, &guard))
        .await
        .map_err(|e| format!("创建条目任务异常: {e}"))?
}

pub fn rename_entry_sync(old_path: String, new_name: String) -> Result<String, String> {
    let clean_name = validate_entry_name(&new_name)?;
    let old = PathBuf::from(&old_path);
    let parent = old.parent().ok_or("无效的路径")?;
    let target = parent.join(clean_name);

    let same_case_insensitive = old
        .file_name()
        .and_then(|s| s.to_str())
        .map(|s| s.eq_ignore_ascii_case(clean_name))
        .unwrap_or(false);

    if target.exists() && !same_case_insensitive {
        return Err(format!("目标名称已存在: {clean_name}"));
    }
    fs::rename(&old, &target).map_err(|e| format!("重命名失败: {e}"))?;
    Ok(target.to_string_lossy().to_string())
}

const MAX_COPY_ENTRIES: usize = 5_000;
const MAX_COPY_BYTES: u64 = 500 * 1024 * 1024;

fn canonical_or_raw(path: &Path) -> PathBuf {
    fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

fn path_components_eq(a: &std::path::Component<'_>, b: &std::path::Component<'_>) -> bool {
    #[cfg(target_os = "windows")]
    {
        a.as_os_str()
            .to_string_lossy()
            .eq_ignore_ascii_case(&b.as_os_str().to_string_lossy())
    }
    #[cfg(not(target_os = "windows"))]
    {
        a == b
    }
}

fn is_same_path(a: &Path, b: &Path) -> bool {
    let ca = canonical_or_raw(a);
    let cb = canonical_or_raw(b);
    let a_comps: Vec<_> = ca.components().collect();
    let b_comps: Vec<_> = cb.components().collect();
    a_comps.len() == b_comps.len()
        && a_comps
            .iter()
            .zip(b_comps.iter())
            .all(|(x, y)| path_components_eq(x, y))
}

fn is_same_or_descendant(dir: &Path, candidate: &Path) -> bool {
    let c_dir = canonical_or_raw(dir);
    let c_cand = canonical_or_raw(candidate);
    let dir_comps: Vec<_> = c_dir.components().collect();
    let cand_comps: Vec<_> = c_cand.components().collect();
    cand_comps.len() >= dir_comps.len()
        && dir_comps
            .iter()
            .zip(cand_comps.iter())
            .all(|(x, y)| path_components_eq(x, y))
}

fn split_copy_name(file_name: &str, is_dir: bool) -> (&str, &str) {
    if is_dir {
        return (file_name, "");
    }
    if let Some(dot) = file_name.rfind('.') {
        if dot > 0 && dot < file_name.len() - 1 {
            return (&file_name[..dot], &file_name[dot..]);
        }
    }
    (file_name, "")
}

fn next_available_copy_path(dest_dir: &Path, file_name: &str, is_dir: bool) -> PathBuf {
    let direct = dest_dir.join(file_name);
    if !direct.exists() {
        return direct;
    }
    let (stem, ext) = split_copy_name(file_name, is_dir);
    let first_copy = dest_dir.join(format!("{stem} copy{ext}"));
    if !first_copy.exists() {
        return first_copy;
    }
    let mut index = 2usize;
    loop {
        let candidate = dest_dir.join(format!("{stem} copy {index}{ext}"));
        if !candidate.exists() {
            return candidate;
        }
        index += 1;
    }
}

fn scan_copy_budget(src: &Path, entries: &mut usize, bytes: &mut u64) -> Result<(), String> {
    let meta = fs::symlink_metadata(src).map_err(|e| format!("无法读取源文件信息: {e}"))?;
    if meta.file_type().is_symlink() {
        return Ok(());
    }
    *entries += 1;
    if *entries > MAX_COPY_ENTRIES {
        return Err(format!(
            "待复制内容超过 {MAX_COPY_ENTRIES} 个条目，请使用系统文件管理器操作"
        ));
    }
    if meta.is_file() {
        *bytes = bytes.saturating_add(meta.len());
        if *bytes > MAX_COPY_BYTES {
            return Err("待复制内容超过 500 MB 上限，请使用系统文件管理器操作".to_string());
        }
        return Ok(());
    }
    if meta.is_dir() {
        let rd = fs::read_dir(src).map_err(|e| format!("无法读取目录 {}: {e}", src.display()))?;
        for item in rd {
            let entry = item.map_err(|e| format!("读取目录项失败: {e}"))?;
            scan_copy_budget(&entry.path(), entries, bytes)?;
        }
    }
    Ok(())
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| format!("创建目标目录失败: {e}"))?;
    let rd = fs::read_dir(src).map_err(|e| format!("无法读取源目录: {e}"))?;
    for item in rd {
        let entry = item.map_err(|e| format!("读取目录项失败: {e}"))?;
        let child_src = entry.path();
        let meta = fs::symlink_metadata(&child_src)
            .map_err(|e| format!("读取文件属性失败: {e}"))?;
        if meta.file_type().is_symlink() {
            continue;
        }
        let child_dst = dst.join(entry.file_name());
        if meta.is_dir() {
            copy_dir_recursive(&child_src, &child_dst)?;
        } else if meta.is_file() {
            fs::copy(&child_src, &child_dst).map_err(|e| format!("复制文件失败: {e}"))?;
        }
    }
    Ok(())
}

pub fn move_entry_inner(src_path: &str, dest_dir: &str) -> Result<String, String> {
    let src = PathBuf::from(src_path);
    let dst_dir = PathBuf::from(dest_dir);

    let src_meta = fs::symlink_metadata(&src).map_err(|_| format!("源文件或目录不存在: {src_path}"))?;
    if !dst_dir.is_dir() {
        return Err(format!("目标目录不存在: {dest_dir}"));
    }

    let file_name = src
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or("无效的源路径")?;

    if let Some(parent) = src.parent() {
        if is_same_path(parent, &dst_dir) {
            return Ok(src.to_string_lossy().to_string());
        }
    }

    if src_meta.is_dir() && is_same_or_descendant(&src, &dst_dir) {
        return Err("不能将目录移动到其自身或子目录内".to_string());
    }

    let target = dst_dir.join(file_name);
    if target.exists() {
        return Err(format!("目标目录已存在同名项: {file_name}"));
    }

    match fs::rename(&src, &target) {
        Ok(()) => Ok(target.to_string_lossy().to_string()),
        Err(rename_err) => {
            // Cross-device fallback: copy then remove
            let mut entries = 0usize;
            let mut bytes = 0u64;
            scan_copy_budget(&src, &mut entries, &mut bytes)
                .map_err(|_| format!("移动失败: {rename_err}"))?;
            if src_meta.is_dir() {
                copy_dir_recursive(&src, &target)
                    .map_err(|e| format!("移动失败: {rename_err} ({e})"))?;
                fs::remove_dir_all(&src).map_err(|e| format!("移动后清理源目录失败: {e}"))?;
            } else {
                fs::copy(&src, &target)
                    .map_err(|e| format!("移动失败: {rename_err} ({e})"))?;
                fs::remove_file(&src).map_err(|e| format!("移动后清理源文件失败: {e}"))?;
            }
            Ok(target.to_string_lossy().to_string())
        }
    }
}

#[tauri::command]
pub async fn move_entry(src_path: String, dest_dir: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || move_entry_inner(&src_path, &dest_dir))
        .await
        .map_err(|e| format!("移动任务异常: {e}"))?
}

pub fn copy_entry_inner(src_path: &str, dest_dir: &str) -> Result<String, String> {
    let src = PathBuf::from(src_path);
    let dst_dir = PathBuf::from(dest_dir);

    let src_meta = fs::symlink_metadata(&src).map_err(|_| format!("源文件或目录不存在: {src_path}"))?;
    if !dst_dir.is_dir() {
        return Err(format!("目标目录不存在: {dest_dir}"));
    }

    let file_name = src
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or("无效的源路径")?;

    if src_meta.is_dir() && is_same_or_descendant(&src, &dst_dir) {
        return Err("不能将目录复制到其自身或子目录内".to_string());
    }

    let mut entries = 0usize;
    let mut bytes = 0u64;
    scan_copy_budget(&src, &mut entries, &mut bytes)?;

    let target = next_available_copy_path(&dst_dir, file_name, src_meta.is_dir());
    if src_meta.is_dir() {
        copy_dir_recursive(&src, &target)?;
    } else {
        fs::copy(&src, &target).map_err(|e| format!("复制文件失败: {e}"))?;
    }
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn copy_entry(src_path: String, dest_dir: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || copy_entry_inner(&src_path, &dest_dir))
        .await
        .map_err(|e| format!("复制任务异常: {e}"))?
}

#[tauri::command]
pub async fn rename_entry(old_path: String, new_name: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || rename_entry_sync(old_path, new_name))
        .await
        .map_err(|e| format!("重命名任务异常: {e}"))?
}

pub fn trash_entry_sync(path: String) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        trash::delete(&path).map_err(|e| format!("移入回收站失败: {e}"))
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let p = Path::new(&path);
        if p.is_dir() {
            fs::remove_dir_all(p).map_err(|e| format!("删除目录失败: {e}"))
        } else {
            fs::remove_file(p).map_err(|e| format!("删除文件失败: {e}"))
        }
    }
}

#[tauri::command]
pub async fn trash_entry(path: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || trash_entry_sync(path))
        .await
        .map_err(|e| format!("移入回收站任务异常: {e}"))?
}

pub fn path_kind_sync(path: &str) -> String {
    let p = PathBuf::from(path);
    match fs::metadata(&p) {
        Ok(meta) => {
            if meta.is_dir() {
                "dir".to_string()
            } else {
                "file".to_string()
            }
        }
        Err(_) => "missing".to_string(),
    }
}

#[tauri::command]
pub async fn path_kind(path: String) -> String {
    tokio::task::spawn_blocking(move || path_kind_sync(&path))
        .await
        .unwrap_or_else(|_| "missing".to_string())
}

/// Opens the system file manager with `path` selected.
///
/// Windows uses `explorer /select`, macOS `open -R`; on Linux the closest
/// equivalent is opening the containing folder. Returning an error instead of
/// silently succeeding keeps the "Show in Explorer" menu item honest on
/// platforms that cannot do it.
pub fn reveal_in_explorer_sync(path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let clean = strip_windows_verbatim(&path)
            .replace('/', "\\")
            .replace('"', "");
        let is_dir = Path::new(&clean).is_dir();
        let mut cmd = std::process::Command::new("explorer");
        if is_dir {
            cmd.raw_arg(format!("\"{clean}\""));
        } else {
            cmd.raw_arg(format!("/select,\"{clean}\""));
        }
        cmd.creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("无法打开资源管理器: {e}"))?;
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        let status = std::process::Command::new("open")
            .arg("-R")
            .arg(&path)
            .status()
            .map_err(|e| format!("无法打开访达: {e}"))?;
        if status.success() {
            Ok(())
        } else {
            Err("无法在访达中显示该文件".to_string())
        }
    }
    #[cfg(all(unix, not(target_os = "macos"), not(any(target_os = "android", target_os = "ios"))))]
    {
        let target = Path::new(&path);
        let dir = if target.is_dir() {
            target.to_path_buf()
        } else {
            target.parent().map(|p| p.to_path_buf()).unwrap_or_default()
        };
        std::process::Command::new("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("无法打开文件管理器: {e}"))?;
        Ok(())
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = path;
        Err("此平台不支持在文件管理器中显示".to_string())
    }
}

#[tauri::command]
pub async fn reveal_in_explorer(path: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || reveal_in_explorer_sync(path))
        .await
        .map_err(|e| format!("打开资源管理器任务异常: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    fn make_temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("houxue-test-fs-{label}-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn self_write_guard_matches_across_slashes_and_creation() {
        let dir = make_temp_dir("guard");
        let guard = SelfWriteGuard::default();
        let file = dir.join("中文 笔记.md");

        // Mark before file exists
        guard.mark_written(&file);
        fs::write(&file, "hello").unwrap();

        // Check with canonical/mixed slash path after file exists
        let alt = PathBuf::from(file.to_string_lossy().replace('\\', "/"));
        assert!(guard.is_recent_self_write(&alt));
        assert!(guard.is_recent_self_write(&file));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn read_dir_handles_unicode_spaces_and_hides_git_only() {
        let dir = make_temp_dir("readdir");
        fs::create_dir_all(dir.join("node_modules")).unwrap();
        fs::create_dir_all(dir.join(".git")).unwrap();
        fs::create_dir_all(dir.join("target")).unwrap();
        fs::create_dir_all(dir.join("文档 目录")).unwrap();
        fs::write(dir.join("01-中文.md"), "内容").unwrap();

        let nodes = read_dir_sync(
            dir.to_string_lossy().to_string(),
            dir.to_string_lossy().to_string(),
        )
        .unwrap();

        let names: Vec<&str> = nodes.iter().map(|n| n.name.as_str()).collect();
        assert_eq!(names, vec!["node_modules", "target", "文档 目录", "01-中文.md"]);
        assert!(nodes[0].is_dir);
        assert!(nodes[1].is_dir);
        assert!(nodes[2].is_dir);
        assert!(!nodes[3].is_dir);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn read_file_detects_binary_large_crlf_and_rejects_dir() {
        let dir = make_temp_dir("readfile");

        // Directory should return clean error
        assert!(read_file_sync(dir.to_string_lossy().to_string()).is_err());

        // Normal CRLF file
        let text_path = dir.join("note.md");
        fs::write(&text_path, "第一行\r\n第二行").unwrap();
        let payload = read_file_sync(text_path.to_string_lossy().to_string()).unwrap();
        assert!(!payload.is_binary);
        assert!(!payload.is_large);
        assert!(!payload.is_virtual);
        assert_eq!(payload.eol, "CRLF");
        assert_eq!(payload.content, "第一行\r\n第二行");

        // Binary file with null byte in first 8KB
        let bin_path = dir.join("app.dat");
        fs::write(&bin_path, b"HDR\x00\x01\x02").unwrap();
        let bin_payload = read_file_sync(bin_path.to_string_lossy().to_string()).unwrap();
        assert!(bin_payload.is_binary);
        assert!(bin_payload.content.is_empty());

        // Large text file > 2MB (editable large mode)
        let large_path = dir.join("large.txt");
        let large_bytes = vec![b'x'; (LARGE_FILE_THRESHOLD as usize) + 128];
        fs::write(&large_path, large_bytes).unwrap();
        let large_payload = read_file_sync(large_path.to_string_lossy().to_string()).unwrap();
        assert!(!large_payload.is_binary);
        assert!(large_payload.is_large);
        assert!(!large_payload.is_virtual);
        assert_eq!(large_payload.eol, "LF");

        // Virtual text file > 10MB (streaming read-only mode)
        let virtual_path = dir.join("huge.log");
        let virtual_bytes = vec![b'y'; (VIRTUAL_FILE_THRESHOLD as usize) + 128];
        fs::write(&virtual_path, virtual_bytes).unwrap();
        let virtual_payload = read_file_sync(virtual_path.to_string_lossy().to_string()).unwrap();
        assert!(!virtual_payload.is_binary);
        assert!(virtual_payload.is_large);
        assert!(virtual_payload.is_virtual);
        assert!(virtual_payload.content.is_empty());
        assert_eq!(virtual_payload.size, VIRTUAL_FILE_THRESHOLD + 128);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn create_and_rename_validate_names_and_allow_case_only_rename() {
        let dir = make_temp_dir("crud");
        let guard = SelfWriteGuard::default();
        let dir_str = dir.to_string_lossy().to_string();

        assert!(create_entry_inner(&dir_str, "../escape.md", false, &guard).is_err());
        assert!(create_entry_inner(&dir_str, "bad:name.md", false, &guard).is_err());
        assert!(create_entry_inner(&dir_str, "   ", false, &guard).is_err());

        let created = create_entry_inner(&dir_str, "draft.md", false, &guard).unwrap();
        assert!(Path::new(&created).exists());

        // Duplicate rejected
        assert!(create_entry_inner(&dir_str, "draft.md", false, &guard).is_err());

        // Case-only rename should succeed on Windows
        let renamed = rename_entry_sync(created, "Draft.md".to_string()).unwrap();
        assert!(Path::new(&renamed).exists());
        assert!(renamed.ends_with("Draft.md"));

        assert_eq!(path_kind_sync(&dir_str), "dir");
        assert_eq!(path_kind_sync(&renamed), "file");
        assert_eq!(
            path_kind_sync(&dir.join("missing.md").to_string_lossy()),
            "missing"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    /// The poll fallback leans on this: structural changes must move the
    /// signature, plain content edits must not (those come from the watcher).
    #[test]
    fn dir_signature_tracks_structure_not_content() {
        let dir = make_temp_dir("dir-sig");
        let dir_str = dir.to_string_lossy().to_string();

        let before = dir_signature_of(&dir_str);
        assert!(before.exists);
        assert!(before.modified_ms > 0);

        std::thread::sleep(std::time::Duration::from_millis(30));
        fs::write(dir.join("note.md"), "one").unwrap();
        let after_add = dir_signature_of(&dir_str);
        assert_ne!(
            before.modified_ms, after_add.modified_ms,
            "adding an entry must change the directory signature"
        );

        std::thread::sleep(std::time::Duration::from_millis(30));
        fs::write(dir.join("note.md"), "two").unwrap();
        let after_edit = dir_signature_of(&dir_str);
        assert_eq!(
            after_add.modified_ms, after_edit.modified_ms,
            "rewriting a file must not change the directory signature"
        );

        fs::remove_dir_all(&dir).unwrap();
        let gone = dir_signature_of(&dir_str);
        assert!(!gone.exists);
        assert_eq!(gone.modified_ms, 0);
    }

    #[test]
    fn move_entry_moves_files_and_dirs_and_rejects_conflicts_and_cycles() {
        let dir = make_temp_dir("move-entry");
        let src_dir = dir.join("src");
        let sibling_prefix_dir = dir.join("src-tauri");
        let nested_dir = src_dir.join("nested");
        fs::create_dir_all(&nested_dir).unwrap();
        fs::create_dir_all(&sibling_prefix_dir).unwrap();

        let file_a = src_dir.join("a.md");
        fs::write(&file_a, "hello").unwrap();
        let existing_a = sibling_prefix_dir.join("a.md");
        fs::write(&existing_a, "keep-me").unwrap();

        // Name collision must be rejected without overwriting
        let conflict = move_entry_inner(
            &file_a.to_string_lossy(),
            &sibling_prefix_dir.to_string_lossy(),
        );
        assert!(conflict.is_err());
        assert_eq!(fs::read_to_string(&existing_a).unwrap(), "keep-me");
        assert!(file_a.exists());

        // Moving directory into itself or descendant must fail
        assert!(move_entry_inner(&src_dir.to_string_lossy(), &src_dir.to_string_lossy()).is_err());
        assert!(move_entry_inner(&src_dir.to_string_lossy(), &nested_dir.to_string_lossy()).is_err());

        // Moving `src` into `src-tauri` (shared string prefix, different path segment) must succeed
        let moved_dir = move_entry_inner(
            &src_dir.to_string_lossy(),
            &sibling_prefix_dir.to_string_lossy(),
        )
        .unwrap();
        assert!(!src_dir.exists());
        assert!(Path::new(&moved_dir).join("a.md").exists());
        assert!(Path::new(&moved_dir).join("nested").is_dir());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn copy_entry_duplicates_with_unique_names_and_rejects_cycles() {
        let dir = make_temp_dir("copy-entry");
        let note = dir.join("note.md");
        fs::write(&note, "body").unwrap();
        let dotfile = dir.join(".env");
        fs::write(&dotfile, "K=V").unwrap();

        // Same-directory duplicates get incremental "copy" suffixes
        let copy1 = copy_entry_inner(&note.to_string_lossy(), &dir.to_string_lossy()).unwrap();
        let copy2 = copy_entry_inner(&note.to_string_lossy(), &dir.to_string_lossy()).unwrap();
        assert!(copy1.ends_with("note copy.md"));
        assert!(copy2.ends_with("note copy 2.md"));
        assert_eq!(fs::read_to_string(&copy1).unwrap(), "body");
        assert_eq!(fs::read_to_string(&copy2).unwrap(), "body");

        let dot_copy =
            copy_entry_inner(&dotfile.to_string_lossy(), &dir.to_string_lossy()).unwrap();
        assert!(dot_copy.ends_with(".env copy"));

        // Recursive directory copy and cycle guard
        let sub = dir.join("docs");
        let sub_child = sub.join("inner");
        fs::create_dir_all(&sub_child).unwrap();
        fs::write(sub_child.join("x.md"), "deep").unwrap();

        assert!(copy_entry_inner(&sub.to_string_lossy(), &sub.to_string_lossy()).is_err());
        assert!(copy_entry_inner(&sub.to_string_lossy(), &sub_child.to_string_lossy()).is_err());

        let sub_copy = copy_entry_inner(&sub.to_string_lossy(), &dir.to_string_lossy()).unwrap();
        assert!(sub_copy.ends_with("docs copy"));
        assert_eq!(
            fs::read_to_string(Path::new(&sub_copy).join("inner").join("x.md")).unwrap(),
            "deep"
        );

        let _ = fs::remove_dir_all(&dir);
    }
}
