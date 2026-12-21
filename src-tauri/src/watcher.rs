use crate::fs::SelfWriteGuard;
use notify_debouncer_mini::notify::RecursiveMode;
use notify_debouncer_mini::{new_debouncer, DebouncedEventKind, Debouncer};
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

#[derive(Clone)]
pub struct WatcherState {
    debouncer: Arc<Mutex<Option<Debouncer<notify::RecommendedWatcher>>>>,
}

impl Default for WatcherState {
    fn default() -> Self {
        Self {
            debouncer: Arc::new(Mutex::new(None)),
        }
    }
}

impl WatcherState {
    pub fn stop(&self) {
        if let Ok(mut lock) = self.debouncer.lock() {
            *lock = None;
        }
    }

    pub fn watch_with_callback<F>(
        &self,
        root: &str,
        self_guard: SelfWriteGuard,
        on_event: F,
    ) -> Result<(), String>
    where
        F: Fn(Vec<String>, bool, bool) + Send + 'static,
    {
        let root_path = PathBuf::from(root);
        if !root_path.is_dir() {
            return Err("工作区目录不存在".to_string());
        }

        let mut debouncer = new_debouncer(
            Duration::from_millis(300),
            move |res: Result<Vec<notify_debouncer_mini::DebouncedEvent>, notify::Error>| {
                // A backend error (on Windows usually a ReadDirectoryChangesW
                // buffer overflow after a burst of writes) means events were
                // dropped and the watcher may be permanently deaf. Ask the UI for
                // a full refresh instead of silently going stale.
                let Ok(events) = res else {
                    eprintln!(
                        "houxue watcher: backend error, requesting rescan: {:?}",
                        res.err()
                    );
                    on_event(Vec::new(), false, true);
                    return;
                };
                {
                    let mut changed_paths = Vec::new();
                    let mut seen = HashSet::new();
                    let mut git_dirty = false;

                    for ev in events {
                        if ev.kind != DebouncedEventKind::Any {
                            continue;
                        }
                        let p = &ev.path;
                        if should_ignore_path(p) {
                            continue;
                        }
                        if let Some(relevant_git_change) = classify_git_internal_path(p) {
                            if relevant_git_change {
                                git_dirty = true;
                            }
                            continue;
                        }

                        git_dirty = true;
                        if !self_guard.is_recent_self_write(p) {
                            let p_str = p.to_string_lossy().to_string();
                            if seen.insert(p_str.clone()) {
                                changed_paths.push(p_str);
                            }
                        }
                    }

                    if !changed_paths.is_empty() || git_dirty {
                        on_event(changed_paths, git_dirty, false);
                    }
                }
            },
        )
        .map_err(|e| format!("初始化文件监听失败: {e}"))?;

        debouncer
            .watcher()
            .watch(&root_path, RecursiveMode::Recursive)
            .map_err(|e| format!("监听目录失败: {e}"))?;

        if let Ok(mut lock) = self.debouncer.lock() {
            *lock = Some(debouncer);
        }

        Ok(())
    }
}

#[derive(Clone, Serialize)]
struct FsChangedPayload {
    paths: Vec<String>,
    /// Set when the watcher itself failed and the UI must rebuild its view.
    rescan: bool,
}

pub(crate) fn should_ignore_path(path: &Path) -> bool {
    let mut prev_was_git = false;
    let mut comps = path.components().peekable();
    while let Some(comp) = comps.next() {
        if let Component::Normal(os_str) = comp {
            let name = os_str.to_string_lossy().to_ascii_lowercase();
            // Ignore descendants inside heavy dirs to avoid event storms, while still
            // letting the dir entry itself report creation/deletion to the Project tree.
            if comps.peek().is_some()
                && matches!(name.as_str(), "node_modules" | "target" | "dist" | ".vite")
            {
                return true;
            }
            if prev_was_git && matches!(name.as_str(), "objects" | "logs" | "hooks" | "info") {
                return true;
            }
            prev_was_git = name == ".git";
        } else {
            prev_was_git = false;
        }
    }
    false
}

pub(crate) fn classify_git_internal_path(path: &Path) -> Option<bool> {
    let comps: Vec<String> = path
        .components()
        .filter_map(|c| match c {
            Component::Normal(os) => Some(os.to_string_lossy().to_ascii_lowercase()),
            _ => None,
        })
        .collect();

    let git_idx = comps.iter().position(|c| c == ".git")?;
    let sub = &comps[git_idx + 1..];
    if sub.is_empty() {
        return Some(false);
    }
    let first = sub[0].as_str();
    let is_relevant = matches!(
        first,
        "index" | "head" | "refs" | "packed-refs" | "merge_head" | "rebase-merge" | "rebase-apply"
    );
    Some(is_relevant)
}

#[tauri::command]
pub async fn watch_workspace(
    root: String,
    app: AppHandle,
    state: tauri::State<'_, WatcherState>,
    guard: tauri::State<'_, SelfWriteGuard>,
) -> Result<(), String> {
    let state_clone = state.inner().clone();
    let guard_clone = guard.inner().clone();
    tokio::task::spawn_blocking(move || {
        let app_handle = app.clone();
        state_clone.watch_with_callback(
            &root,
            guard_clone,
            move |changed_paths, git_dirty, rescan| {
                if !changed_paths.is_empty() || rescan {
                    let _ = app_handle.emit(
                        "fs:changed",
                        FsChangedPayload {
                            paths: changed_paths,
                            rescan,
                        },
                    );
                }
                if git_dirty {
                    let _ = app_handle.emit("git:dirty", ());
                }
            },
        )
    })
    .await
    .map_err(|e| format!("文件监听任务异常: {e}"))?
}

#[tauri::command]
pub async fn unwatch_workspace(state: tauri::State<'_, WatcherState>) -> Result<(), String> {
    let state_clone = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        state_clone.stop();
    })
    .await
    .map_err(|e| format!("停止文件监听任务异常: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ignores_heavy_and_git_object_dirs() {
        assert!(should_ignore_path(Path::new("/repo/node_modules/pkg/index.js")));
        assert!(should_ignore_path(Path::new("/repo/src-tauri/target/debug/houxue.exe")));
        assert!(should_ignore_path(Path::new("/repo/dist/index.html")));
        assert!(should_ignore_path(Path::new("/repo/.vite/deps/chunk.js")));
        assert!(should_ignore_path(Path::new("/repo/.git/objects/aa/bb")));
        assert!(should_ignore_path(Path::new("/repo/.git/logs/HEAD")));

        // Top-level directory entries themselves must remain visible to the watcher
        // so creating or deleting them refreshes the parent folder in Project tree.
        assert!(!should_ignore_path(Path::new("/repo/node_modules")));
        assert!(!should_ignore_path(Path::new("/repo/target")));
        assert!(!should_ignore_path(Path::new("/repo/dist")));
        assert!(!should_ignore_path(Path::new("/repo/notes/中文笔记.md")));
        assert!(!should_ignore_path(Path::new("/repo/.git/HEAD")));
        assert!(!should_ignore_path(Path::new("/repo/.git/index")));

        #[cfg(target_os = "windows")]
        {
            assert!(should_ignore_path(Path::new(r"D:\repo\node_modules\pkg\index.js")));
            assert!(!should_ignore_path(Path::new(r"D:\repo\target")));
            assert!(!should_ignore_path(Path::new(r"D:\repo\notes\中文笔记.md")));
        }
    }

    #[test]
    fn classifies_git_internal_paths_accurately() {
        assert_eq!(classify_git_internal_path(Path::new("/repo/README.md")), None);
        assert_eq!(classify_git_internal_path(Path::new("/repo/.git/HEAD")), Some(true));
        assert_eq!(classify_git_internal_path(Path::new("/repo/.git/index")), Some(true));
        assert_eq!(
            classify_git_internal_path(Path::new("/repo/.git/refs/heads/main")),
            Some(true)
        );
        assert_eq!(classify_git_internal_path(Path::new("/repo/.git/config")), Some(false));

        #[cfg(target_os = "windows")]
        {
            assert_eq!(classify_git_internal_path(Path::new(r"D:\repo\.git\HEAD")), Some(true));
        }
    }

    /// Creating a file or a folder must produce a change event — the tree only
    /// reflects what the watcher reports, so creation (not just modification)
    /// is the case that matters for the Project view.
    #[test]
    fn reports_newly_created_files_and_folders() {
        let root = std::env::temp_dir().join(format!(
            "houxue-watch-create-{}",
            uuid::Uuid::new_v4()
        ));
        fs_create_dir(&root);

        let watcher = WatcherState::default();
        let seen: std::sync::Arc<std::sync::Mutex<Vec<String>>> =
            std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let sink = std::sync::Arc::clone(&seen);
        watcher
            .watch_with_callback(
                root.to_string_lossy().as_ref(),
                SelfWriteGuard::default(),
                move |paths, _git_dirty, _rescan| {
                    if let Ok(mut lock) = sink.lock() {
                        lock.extend(paths);
                    }
                },
            )
            .expect("watcher should start");

        std::thread::sleep(Duration::from_millis(600));

        let new_dir = root.join("新目录");
        std::fs::create_dir(&new_dir).unwrap();
        let nested = new_dir.join("笔记.md");
        std::fs::write(&nested, "hello").unwrap();
        let top_file = root.join("root-new.md");
        std::fs::write(&top_file, "top").unwrap();
        let target_dir = root.join("target");
        let target_artifact = target_dir.join("debug").join("artifact.bin");
        std::fs::create_dir_all(target_artifact.parent().unwrap()).unwrap();
        std::fs::write(&target_artifact, b"bin").unwrap();

        let deadline = std::time::Instant::now() + Duration::from_secs(6);
        let mut collected = Vec::new();
        while std::time::Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(100));
            let snapshot = seen.lock().map(|l| l.clone()).unwrap_or_default();
            if snapshot.iter().any(|p| p.ends_with("新目录"))
                && snapshot.iter().any(|p| p.ends_with("笔记.md"))
                && snapshot.iter().any(|p| p.ends_with("root-new.md"))
                && snapshot.iter().any(|p| p.ends_with("target"))
            {
                collected = snapshot;
                break;
            }
            collected = snapshot;
        }

        watcher.stop();
        let _ = std::fs::remove_dir_all(&root);

        assert!(
            collected.iter().any(|p| p.ends_with("新目录")),
            "missing event for the new folder, got: {collected:?}"
        );
        assert!(
            collected.iter().any(|p| p.ends_with("root-new.md")),
            "missing event for the new file at the workspace root, got: {collected:?}"
        );
        assert!(
            collected.iter().any(|p| p.ends_with("target")),
            "missing event for the newly created target folder, got: {collected:?}"
        );
        assert!(
            !collected.iter().any(|p| p.ends_with("artifact.bin")),
            "nested artifact inside target should be ignored, got: {collected:?}"
        );
    }

    fn fs_create_dir(path: &Path) {
        std::fs::create_dir_all(path).unwrap();
    }
}
