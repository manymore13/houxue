pub mod clipboard;
pub mod fs;
pub mod git;
pub mod git_clone_progress;
pub mod git_credentials;
pub mod git_libgit2;

// Mobile targets ship no `git` binary, so the in-process libgit2 engine takes
// over every version-control command there. Desktop keeps the proven CLI path.
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub use git as git_engine;
#[cfg(any(target_os = "android", target_os = "ios"))]
pub use git_libgit2 as git_engine;
pub mod large_file;
pub mod platform;
pub mod preview_server;
pub mod pty;
pub mod search;
pub mod session;
pub mod updater;
pub mod watcher;
pub mod window_fix;
pub mod workspace_shell;

use fs::SelfWriteGuard;
use large_file::LargeFileManager;
use preview_server::PreviewServerState;
use pty::PtyManager;
use search::{SearchCancelState, WorkspaceIndexState};
use std::sync::Arc;
use tauri::{Manager, RunEvent};
use updater::PendingUpdateState;
use watcher::WatcherState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init());
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build());

    let startup_workspace = platform::parse_startup_workspace_from_args(std::env::args());
    let initial_title = platform::format_window_title_for_workspace(startup_workspace.as_deref());

    let app = builder
        .setup(move |app| {
            #[cfg(desktop)]
            if let Some(main_window) = app.get_webview_window("main") {
                let _ = main_window.set_title(&initial_title);
                // Install the Win32 WM_GETMINMAXINFO subclass BEFORE maximizing so
                // the frameless window maximizes strictly within the monitor's work area
                // (never covering the taskbar or bleeding onto an adjacent screen).
                window_fix::install_window_fix(&main_window);
                let _ = main_window.maximize();
                let _ = main_window.show();
            }
            // Park the credential and identity store paths where libgit2 callbacks
            // can reach them without a Tauri AppHandle.
            if let Ok(path) = git_credentials::credentials_file_path(app.handle()) {
                git_credentials::configure_credentials_path(path);
            }
            if let Ok(path) = git_credentials::identity_file_path(app.handle()) {
                git_credentials::configure_identity_path(path.clone());
                git_libgit2::configure_identity_path(path);
            }
            // Mobile TLS trusts a CA bundle shipped in the APK; the platform
            // store is not reliably readable from an untrusted_app process.
            #[cfg(any(target_os = "android", target_os = "ios"))]
            {
                use tauri::Manager;
                if let Ok(dir) = app.path().app_cache_dir() {
                    let bundle = dir.join("cacert.pem");
                    if std::fs::create_dir_all(&dir).is_ok()
                        && std::fs::write(&bundle, include_bytes!("../assets/cacert.pem")).is_ok()
                    {
                        git_libgit2::configure_ca_bundle(bundle);
                    }
                }
            }
            Ok(())
        })
        .manage(SelfWriteGuard::default())
        .manage(WatcherState::default())
        .manage(PtyManager::default())
        .manage(PreviewServerState::default())
        .manage(LargeFileManager::default())
        .manage(PendingUpdateState::default())
        .manage(git_clone_progress::GitCloneCancelState::default())
        .manage(Arc::new(WorkspaceIndexState::default()))
        .manage(Arc::new(SearchCancelState::default()))
        .manage(platform::StartupWorkspace(startup_workspace))
        .invoke_handler(tauri::generate_handler![
            fs::read_dir,
            fs::dir_signatures,
            fs::read_file,
            fs::write_file,
            fs::save_pasted_image,
            fs::create_entry,
            fs::rename_entry,
            fs::move_entry,
            fs::copy_entry,
            fs::trash_entry,
            fs::path_kind,
            fs::reveal_in_explorer,
            large_file::large_file_open,
            large_file::large_file_info,
            large_file::large_file_read_lines,
            large_file::large_file_search,
            large_file::large_file_close,
            preview_server::start_preview_server,
            preview_server::stop_preview_server,
            preview_server::open_external_url,
            watcher::watch_workspace,
            watcher::unwatch_workspace,
            session::load_session,
            session::save_session,
            search::list_workspace_files,
            search::refresh_workspace_index,
            search::search_workspace_files,
            search::search_in_files,
            git_engine::git_init,
            git_engine::git_status,
            git_engine::git_diff_content,
            git_engine::git_stage,
            git_engine::git_unstage,
            git_engine::git_rollback,
            git_engine::git_commit,
            git_engine::git_last_commit_message,
            git_engine::git_log,
            git_engine::git_commit_files,
            git_engine::git_commit_branches,
            git_engine::git_branches,
            git_engine::git_tags,
            git_engine::git_checkout,
            git_engine::git_create_branch,
            git_engine::git_delete_branch,
            git_engine::git_merge,
            git_engine::git_merge_action,
            git_engine::git_rebase,
            git_engine::git_rebase_action,
            git_engine::git_resolve_conflict,
            git_engine::git_reset,
            git_engine::git_cherry_pick,
            git_engine::git_cherry_pick_action,
            git_engine::git_revert,
            git_engine::git_revert_action,
            git_engine::git_stash_list,
            git_engine::git_stash_push,
            git_engine::git_stash_apply,
            git_engine::git_stash_drop,
            git_engine::git_remote_op,
            git_engine::git_create_tag,
            git_engine::git_delete_tag,
            git_engine::git_push_tag,
            git_engine::git_push_preview,
            git_engine::git_remote_tags,
            git_engine::git_push,
            git_engine::git_clone,
            git_engine::git_clone_with_progress,
            git_engine::git_cancel_clone,
            git_credentials::list_git_credentials,
            git_credentials::save_git_credential,
            git_credentials::delete_git_credential,
            git_credentials::get_git_identity,
            git_credentials::save_git_identity,
            clipboard::read_clipboard_text,
            pty::pty_spawn,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill,
            platform::get_platform_info,
            platform::get_startup_workspace,
            platform::open_in_new_window,
            updater::updater_check,
            updater::updater_install,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Houxue application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            let watcher_state = app_handle.state::<WatcherState>();
            watcher_state.stop();
            let pty_mgr = app_handle.state::<PtyManager>();
            pty_mgr.kill_all();
            let preview_srv = app_handle.state::<PreviewServerState>();
            preview_srv.stop();
            let large_files = app_handle.state::<LargeFileManager>();
            large_files.close_all();
        }
    });
}
