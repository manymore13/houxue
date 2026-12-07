use crate::fs::SelfWriteGuard;
use notify_debouncer_mini::notify::RecursiveMode;
use notify_debouncer_mini::{new_debouncer, DebouncedEventKind, Debouncer};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

pub struct WatcherState {
    debouncer: Mutex<Option<Debouncer<notify::RecommendedWatcher>>>,
}

impl Default for WatcherState {
    fn default() -> Self {
        Self {
            debouncer: Mutex::new(None),
        }
    }
}

#[derive(Clone, Serialize)]
struct FsChangedPayload {
    paths: Vec<String>,
}

fn should_ignore_path(path: &Path) -> bool {
    let s = path.to_string_lossy().to_lowercase();
    s.contains("\\node_modules\\")
        || s.contains("/node_modules/")
        || s.contains("\\target\\")
        || s.contains("/target/")
        || s.contains("\\dist\\")
        || s.contains("/dist/")
        || s.contains("\\.vite\\")
        || s.contains("\\.git\\objects")
        || s.contains("\\.git\\logs")
}

#[tauri::command]
pub fn watch_workspace(
    root: String,
    app: AppHandle,
    state: tauri::State<'_, WatcherState>,
    guard: tauri::State<'_, SelfWriteGuard>,
) -> Result<(), String> {
    let root_path = PathBuf::from(&root);
    if !root_path.exists() {
        return Err("工作区目录不存在".to_string());
    }

    let app_handle = app.clone();
    let self_guard = guard.inner().clone();

    let mut debouncer = new_debouncer(
        Duration::from_millis(300),
        move |res: Result<Vec<notify_debouncer_mini::DebouncedEvent>, notify::Error>| {
            if let Ok(events) = res {
                let mut changed_paths = Vec::new();
                let mut git_dirty = false;

                for ev in events {
                    if ev.kind != DebouncedEventKind::Any {
                        continue;
                    }
                    let p = &ev.path;
                    if should_ignore_path(p) {
                        continue;
                    }
                    let p_str = p.to_string_lossy().to_string();
                    let lower = p_str.to_lowercase();
                    if lower.contains("\\.git\\") || lower.contains("/.git/") {
                        if lower.ends_with("index") || lower.ends_with("head") {
                            git_dirty = true;
                        }
                        continue;
                    }

                    git_dirty = true;
                    if !self_guard.is_recent_self_write(p) {
                        changed_paths.push(p_str);
                    }
                }

                if !changed_paths.is_empty() {
                    let _ = app_handle.emit("fs:changed", FsChangedPayload { paths: changed_paths });
                }
                if git_dirty {
                    let _ = app_handle.emit("git:dirty", ());
                }
            }
        },
    )
    .map_err(|e| format!("初始化文件监听失败: {e}"))?;

    debouncer
        .watcher()
        .watch(&root_path, RecursiveMode::Recursive)
        .map_err(|e| format!("监听目录失败: {e}"))?;

    if let Ok(mut lock) = state.debouncer.lock() {
        *lock = Some(debouncer);
    }

    Ok(())
}
