use houxue_lib::fs::{
    create_entry_inner, read_dir_sync, read_file_sync, rename_entry_sync, trash_entry_sync,
    write_file_inner, SelfWriteGuard,
};
use houxue_lib::git::{
    git_branches, git_checkout, git_commit, git_commit_files, git_create_branch, git_diff_content,
    git_init, git_last_commit_message, git_log, git_merge, git_merge_action, git_rebase,
    git_rebase_action, git_resolve_conflict, git_rollback, git_stage, git_status, git_unstage,
};
use houxue_lib::pty::PtyManager;
use houxue_lib::search::{
    search_in_files_sync, search_workspace_files_sync, SearchCancelState, WorkspaceIndexState,
};
use houxue_lib::session::{load_session_from_path, save_session_to_path, SessionState};
use houxue_lib::watcher::WatcherState;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use uuid::Uuid;

// Minimal valid 1x1 transparent PNG
const TINY_PNG: &[u8] = &[
    0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4,
    0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00,
    0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE,
    0x42, 0x60, 0x82,
];

/// RAII temporary sandbox in `std::env::temp_dir()`. Always cleans up on drop.
struct TempSandbox {
    path: PathBuf,
}

impl TempSandbox {
    fn new(label: &str) -> Self {
        let path = std::env::temp_dir().join(format!("houxue-e2e-{label}-{}", Uuid::new_v4()));
        fs::create_dir_all(&path).expect("failed to create temp sandbox");
        Self { path }
    }

    fn path(&self) -> &Path {
        &self.path
    }

    fn root_str(&self) -> String {
        self.path.to_string_lossy().to_string()
    }
}

impl Drop for TempSandbox {
    fn drop(&mut self) {
        for _ in 0..10 {
            if !self.path.exists() {
                return;
            }
            if fs::remove_dir_all(&self.path).is_ok() {
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        let _ = fs::remove_dir_all(&self.path);
    }
}

fn run_git_sync(root: &Path, args: &[&str]) {
    let output = Command::new("git")
        .arg("-c")
        .arg("core.quotepath=false")
        .args(args)
        .current_dir(root)
        .output()
        .expect("failed to run git");
    assert!(
        output.status.success(),
        "git {:?} failed: {}",
        args,
        String::from_utf8_lossy(&output.stderr)
    );
}

/// Purge only the specific test file from Windows Recycle Bin after verifying trash behavior.
#[cfg(target_os = "windows")]
fn verify_and_purge_from_recycle_bin(original_path: &Path) -> bool {
    let target_name = match original_path.file_name().and_then(|s| s.to_str()) {
        Some(n) => n.to_lowercase(),
        None => return false,
    };
    let canon_parent = original_path
        .parent()
        .and_then(|p| fs::canonicalize(p).ok())
        .map(|p| {
            p.to_string_lossy()
                .trim_start_matches(r"\\?\")
                .to_lowercase()
        });
    let sandbox_dir_marker = original_path
        .ancestors()
        .find_map(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .filter(|n| n.starts_with("houxue-e2e-"))
                .map(|n| n.to_lowercase())
        });

    if let Ok(items) = trash::os_limited::list() {
        let matched: Vec<_> = items
            .into_iter()
            .filter(|item| {
                let name_matches = item.name.to_string_lossy().to_lowercase() == target_name;
                if !name_matches {
                    return false;
                }
                let orig_parent = item.original_parent.to_string_lossy().to_lowercase();
                if let Some(ref cp) = canon_parent {
                    if orig_parent == *cp {
                        return true;
                    }
                }
                if let Some(ref marker) = sandbox_dir_marker {
                    if orig_parent.contains(marker) {
                        return true;
                    }
                }
                false
            })
            .collect();
        if !matched.is_empty() {
            let _ = trash::os_limited::purge_all(matched);
            return true;
        }
    }
    false
}

/// Build the full real Git repository fixture in a temp sandbox.
async fn create_rich_git_fixture(label: &str) -> (TempSandbox, String) {
    let sandbox = TempSandbox::new(label);
    let root = sandbox.path();
    let root_str = sandbox.root_str();

    git_init(root_str.clone()).await.expect("git init failed");
    run_git_sync(root, &["config", "user.name", "Houxue E2E Tester"]);
    run_git_sync(root, &["config", "user.email", "e2e@houxue.local"]);

    // .gitignore ignoring ignored_dir/
    fs::write(root.join(".gitignore"), "ignored_dir/\n").unwrap();
    fs::create_dir_all(root.join("ignored_dir")).unwrap();
    fs::write(
        root.join("ignored_dir").join("secret.md"),
        "IGNORED_SECRET 中文关键字 CaseToken 章节-999\n",
    )
    .unwrap();

    // Chinese directory & Chinese Markdown file + nested image
    let cn_dir = root.join("中文目录");
    let assets_dir = cn_dir.join("assets");
    fs::create_dir_all(&assets_dir).unwrap();
    fs::write(
        cn_dir.join("测试文档.md"),
        "# 测试文档\n初始内容：中文搜索关键字\nCaseToken 与 casetoken\n章节-001 介绍\n",
    )
    .unwrap();
    fs::write(assets_dir.join("pic.png"), TINY_PNG).unwrap();

    // Commit 1
    git_stage(
        root_str.clone(),
        vec![
            ".gitignore".to_string(),
            "中文目录/测试文档.md".to_string(),
            "中文目录/assets/pic.png".to_string(),
        ],
    )
    .await
    .unwrap();
    git_commit(root_str.clone(), "init: 初始中文文档与图片".to_string(), false)
        .await
        .unwrap();

    let default_branch = git_status(root_str.clone()).await.unwrap().branch;

    // Commit 2: second commit on default branch
    fs::write(
        cn_dir.join("测试文档.md"),
        "# 测试文档\n第二版内容：中文搜索关键字\nCaseToken 与 casetoken\n章节-002 进阶\n",
    )
    .unwrap();
    git_stage(root_str.clone(), vec!["中文目录/测试文档.md".to_string()])
        .await
        .unwrap();
    git_commit(root_str.clone(), "docs: 更新测试文档到第二版".to_string(), false)
        .await
        .unwrap();

    // Create a second branch with its own commit, then switch back
    git_create_branch(root_str.clone(), "feature/extra-branch".to_string(), None, Some(true))
        .await
        .unwrap();
    fs::write(root.join("branch_note.md"), "分支上的笔记\n").unwrap();
    git_stage(root_str.clone(), vec!["branch_note.md".to_string()])
        .await
        .unwrap();
    git_commit(root_str.clone(), "feat: 分支提交".to_string(), false)
        .await
        .unwrap();
    git_checkout(root_str.clone(), default_branch.clone())
        .await
        .unwrap();

    // >2MB large file (untracked or working tree)
    let mut large_data = "LARGE_FILE_HEADER 中文搜索关键字\n".as_bytes().to_vec();
    large_data.resize(2 * 1024 * 1024 + 4096, b'A');
    fs::write(root.join("large_over_2mb.txt"), large_data).unwrap();

    // Binary file with NUL bytes
    let mut bin_data = b"BIN_HDR\x00\x01\x02".to_vec();
    bin_data.extend_from_slice("中文搜索关键字".as_bytes());
    bin_data.extend_from_slice(b"\x00END");
    bin_data.extend_from_slice(&[0u8; 64]);
    fs::write(root.join("binary_nul.bin"), bin_data).unwrap();

    // Modified (unstaged) Chinese file
    fs::write(
        cn_dir.join("测试文档.md"),
        "# 测试文档\n工作区修改内容：中文搜索关键字\nCaseToken 与 casetoken\n章节-003 最终\n",
    )
    .unwrap();

    // Staged Chinese file
    fs::write(cn_dir.join("已暂存文档.md"), "# 已暂存\n准备提交的内容\n").unwrap();
    git_stage(root_str.clone(), vec!["中文目录/已暂存文档.md".to_string()])
        .await
        .unwrap();

    // Untracked Chinese file
    fs::write(cn_dir.join("未跟踪文档.md"), "# 未跟踪\n临时草稿\n").unwrap();

    (sandbox, default_branch)
}

fn assert_no_octal_escape(path: &str) {
    assert!(
        !path.contains("\\3") && !path.contains("\\2") && !path.starts_with('"'),
        "path unexpectedly contains git octal escape or quotes: {path}"
    );
}

#[cfg(target_os = "windows")]
fn is_process_or_descendant_alive(pid: u32) -> bool {
    let script = format!(
        "$p = Get-CimInstance Win32_Process | Where-Object {{ $_.ProcessId -eq {pid} -or $_.ParentProcessId -eq {pid} }}; if ($p) {{ ($p | ForEach-Object {{ $_.ProcessId }}) -join ',' }}"
    );
    let output = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .output()
        .expect("failed to query Win32_Process");
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    !stdout.is_empty()
}

#[tokio::test]
async fn e2e_1_fs_tree_crud_safe_delete_large_and_binary() {
    let (sandbox, _branch) = create_rich_git_fixture("fs").await;
    let root = sandbox.path();
    let root_str = sandbox.root_str();
    let guard = SelfWriteGuard::default();

    // 1. Directory tree read (root & nested Chinese dir)
    let root_nodes = read_dir_sync(root_str.clone(), root_str.clone()).unwrap();
    assert!(!root_nodes.iter().any(|n| n.name == ".git"), ".git must be hidden");
    assert!(root_nodes.iter().any(|n| n.name == ".gitignore"));
    assert!(root_nodes.iter().any(|n| n.name == "中文目录" && n.is_dir));
    // Directories must sort before files
    let first_file_idx = root_nodes.iter().position(|n| !n.is_dir).unwrap();
    assert!(root_nodes[..first_file_idx].iter().all(|n| n.is_dir));

    let cn_dir_str = root.join("中文目录").to_string_lossy().to_string();
    let cn_nodes = read_dir_sync(cn_dir_str.clone(), root_str.clone()).unwrap();
    let doc_node = cn_nodes
        .iter()
        .find(|n| n.name == "测试文档.md")
        .expect("测试文档.md should exist in 中文目录");
    assert_eq!(doc_node.relative_path, "中文目录/测试文档.md");

    // 2. Read normal Chinese Markdown, nested PNG image, >2MB large file, and binary file
    let doc_payload = read_file_sync(doc_node.path.clone()).unwrap();
    assert!(!doc_payload.is_large);
    assert!(!doc_payload.is_virtual);
    assert!(!doc_payload.is_binary);
    assert!(!doc_payload.is_image);
    assert!(doc_payload.content.contains("工作区修改内容"));

    let img_path = root
        .join("中文目录")
        .join("assets")
        .join("pic.png")
        .to_string_lossy()
        .to_string();
    let img_payload = read_file_sync(img_path).unwrap();
    assert!(img_payload.is_image);
    assert!(img_payload.is_binary);
    assert!(img_payload
        .image_data_url
        .as_deref()
        .unwrap_or("")
        .starts_with("data:image/png;base64,"));

    let large_payload =
        read_file_sync(root.join("large_over_2mb.txt").to_string_lossy().to_string()).unwrap();
    assert!(large_payload.is_large, ">2MB file must set is_large=true");
    assert!(!large_payload.is_virtual, "2~10MB file stays editable");
    assert!(!large_payload.is_binary);
    assert!(large_payload.size > 2 * 1024 * 1024);

    let bin_payload =
        read_file_sync(root.join("binary_nul.bin").to_string_lossy().to_string()).unwrap();
    assert!(bin_payload.is_binary, "NUL-byte file must set is_binary=true");
    assert!(bin_payload.content.is_empty());

    // 3. Create dir, create file, write content, rename, safe delete (trash)
    let created_dir = create_entry_inner(&root_str, "新建测试目录", true, &guard).unwrap();
    assert!(Path::new(&created_dir).is_dir());

    let created_file = create_entry_inner(&created_dir, "临时笔记.md", false, &guard).unwrap();
    assert!(Path::new(&created_file).is_file());

    write_file_inner(&created_file, "第一行\r\n第二行中文内容", &guard).unwrap();
    let written = read_file_sync(created_file.clone()).unwrap();
    assert_eq!(written.eol, "CRLF");
    assert_eq!(written.content, "第一行\r\n第二行中文内容");

    let renamed_file = rename_entry_sync(created_file.clone(), "重命名笔记.md".to_string()).unwrap();
    assert!(!Path::new(&created_file).exists());
    assert!(Path::new(&renamed_file).exists());

    // Safe delete to OS trash
    trash_entry_sync(renamed_file.clone()).unwrap();
    assert!(!Path::new(&renamed_file).exists(), "trashed file must be removed from disk");
    #[cfg(target_os = "windows")]
    {
        let found_in_bin = verify_and_purge_from_recycle_bin(Path::new(&renamed_file));
        assert!(found_in_bin, "safe delete should move file into Windows Recycle Bin");
    }
}

#[tokio::test]
async fn e2e_2_search_respects_gitignore_chinese_case_and_regex() {
    let (sandbox, _branch) = create_rich_git_fixture("search").await;
    let root_str = sandbox.root_str();

    // Workspace file listing respects .gitignore and hides .git
    let idx = WorkspaceIndexState::default();
    let cancel = SearchCancelState::default();
    let qo = search_workspace_files_sync(&idx, &root_str, "", 200, &[]);
    let files: Vec<String> = qo.items.into_iter().map(|i| i.relative_path).collect();
    assert!(files.iter().any(|f| f == "中文目录/测试文档.md"));
    assert!(
        !files.iter().any(|f| f.starts_with("ignored_dir/")),
        "workspace index must respect .gitignore for ignored_dir/"
    );
    assert!(!files.iter().any(|f| f.starts_with(".git/")));

    // Chinese full-text search with *.md mask: skips ignored_dir/ and binary file
    let cn_hits = search_in_files_sync(
        &root_str,
        "中文搜索关键字",
        false,
        false,
        false,
        Some("*.md"),
        false,
        &cancel,
        0,
    )
    .unwrap();
    assert_eq!(
        cn_hits.files.len(),
        1,
        "only 中文目录/测试文档.md should match with *.md mask, got: {:?}",
        cn_hits
            .files
            .iter()
            .map(|h| &h.relative_path)
            .collect::<Vec<_>>()
    );
    assert_eq!(cn_hits.files[0].relative_path, "中文目录/测试文档.md");

    // Verify ignored_dir marker is never matched
    let ignored_hits = search_in_files_sync(
        &root_str,
        "IGNORED_SECRET",
        true,
        false,
        false,
        None,
        false,
        &cancel,
        0,
    )
    .unwrap();
    assert!(
        ignored_hits.files.is_empty(),
        ".gitignore ignored_dir/ must not be searched"
    );

    // Case sensitivity check
    let cs_exact = search_in_files_sync(
        &root_str,
        "CaseToken",
        true,
        false,
        false,
        None,
        false,
        &cancel,
        0,
    )
    .unwrap();
    assert_eq!(cs_exact.files.len(), 1);
    assert_eq!(cs_exact.files[0].matches[0].match_start, 0);

    let cs_miss = search_in_files_sync(
        &root_str,
        "CASETOKEN",
        true,
        false,
        false,
        None,
        false,
        &cancel,
        0,
    )
    .unwrap();
    assert!(
        cs_miss.files.is_empty(),
        "case-sensitive search should not match wrong case"
    );

    let ci_hit = search_in_files_sync(
        &root_str,
        "CASETOKEN",
        false,
        false,
        false,
        None,
        false,
        &cancel,
        0,
    )
    .unwrap();
    assert_eq!(ci_hit.files.len(), 1, "case-insensitive search should match");

    // Regex search on Chinese + digits
    let re_hits = search_in_files_sync(
        &root_str,
        r"章节-\d{3}",
        true,
        true,
        false,
        None,
        false,
        &cancel,
        0,
    )
    .unwrap();
    assert_eq!(re_hits.files.len(), 1);
    assert_eq!(re_hits.files[0].relative_path, "中文目录/测试文档.md");
    assert_eq!(re_hits.files[0].matches[0].line, 4);
    assert_eq!(re_hits.files[0].matches[0].match_start, 0);
    assert_eq!(re_hits.files[0].matches[0].match_end, 6);

    // Invalid regex returns clean Err
    assert!(search_in_files_sync(
        &root_str,
        "(unclosed",
        false,
        true,
        false,
        None,
        false,
        &cancel,
        0,
    )
    .is_err());
}

#[tokio::test]
async fn e2e_3_git_cli_full_workflow_and_edge_cases() {
    // A. Non-Git directory graceful handling
    let non_git = TempSandbox::new("nongit");
    let non_git_root = non_git.root_str();
    let ng_status = git_status(non_git_root.clone()).await.unwrap();
    assert!(!ng_status.is_repo);
    assert!(git_log(non_git_root.clone(), 0, 20, None, None).await.unwrap().is_empty());
    assert!(git_branches(non_git_root.clone()).await.unwrap().is_empty());
    assert!(git_last_commit_message(non_git_root).await.unwrap().is_empty());

    // B. Empty Git repo (no commits yet) graceful handling
    let empty_git = TempSandbox::new("emptygit");
    let empty_root = empty_git.root_str();
    git_init(empty_root.clone()).await.unwrap();
    let empty_status = git_status(empty_root.clone()).await.unwrap();
    assert!(empty_status.is_repo);
    assert!(!empty_status.branch.is_empty());
    assert!(git_log(empty_root.clone(), 0, 20, None, None).await.unwrap().is_empty());
    assert_eq!(git_branches(empty_root.clone()).await.unwrap().len(), 1);
    assert!(git_last_commit_message(empty_root.clone()).await.unwrap().is_empty());

    // Stage & unstage on unborn HEAD (exercises git rm --cached fallback)
    fs::write(empty_git.path().join("首个文件.md"), "hello").unwrap();
    git_stage(empty_root.clone(), vec!["首个文件.md".to_string()])
        .await
        .unwrap();
    let s_staged = git_status(empty_root.clone()).await.unwrap();
    assert_eq!(s_staged.staged.len(), 1);
    assert_eq!(s_staged.staged[0].path, "首个文件.md");
    assert_no_octal_escape(&s_staged.staged[0].path);

    git_unstage(empty_root.clone(), vec!["首个文件.md".to_string()])
        .await
        .unwrap();
    let s_unstaged = git_status(empty_root.clone()).await.unwrap();
    assert!(s_unstaged.staged.is_empty());
    assert_eq!(s_unstaged.unstaged.len(), 1);

    // C. Rich Git repo fixture: status, diff, stage, unstage, rollback, commit, amend, log, branches
    let (sandbox, default_branch) = create_rich_git_fixture("git-full").await;
    let root = sandbox.path();
    let root_str = sandbox.root_str();

    // 1. Status with strict Chinese path assertion (NO octal escapes)
    let st = git_status(root_str.clone()).await.unwrap();
    assert!(st.is_repo);
    assert_eq!(st.branch, default_branch);
    for entry in st.staged.iter().chain(st.unstaged.iter()) {
        assert_no_octal_escape(&entry.path);
    }
    assert!(st.staged.iter().any(|e| e.path == "中文目录/已暂存文档.md" && e.staged));
    assert!(st
        .unstaged
        .iter()
        .any(|e| e.path == "中文目录/测试文档.md" && e.status == "M" && !e.untracked));
    assert!(st
        .unstaged
        .iter()
        .any(|e| e.path == "中文目录/未跟踪文档.md" && e.untracked));

    // 2. Diff (unstaged text, staged text, commit image)
    let unstaged_diff = git_diff_content(
        root_str.clone(),
        "中文目录/测试文档.md".to_string(),
        false,
        None,
    )
    .await
    .unwrap();
    assert_eq!(unstaged_diff.status, "M");
    assert!(unstaged_diff.old_text.contains("第二版内容"));
    assert!(unstaged_diff.new_text.contains("工作区修改内容"));

    let staged_diff = git_diff_content(
        root_str.clone(),
        "中文目录/已暂存文档.md".to_string(),
        true,
        None,
    )
    .await
    .unwrap();
    assert_eq!(staged_diff.status, "A");
    assert!(staged_diff.old_text.is_empty());
    assert!(staged_diff.new_text.contains("准备提交的内容"));

    // 3. Stage & unstage modified Chinese file
    git_stage(root_str.clone(), vec!["中文目录/测试文档.md".to_string()])
        .await
        .unwrap();
    let st2 = git_status(root_str.clone()).await.unwrap();
    assert!(st2.staged.iter().any(|e| e.path == "中文目录/测试文档.md"));

    git_unstage(root_str.clone(), vec!["中文目录/测试文档.md".to_string()])
        .await
        .unwrap();
    let st3 = git_status(root_str.clone()).await.unwrap();
    assert!(!st3.staged.iter().any(|e| e.path == "中文目录/测试文档.md"));
    assert!(st3.unstaged.iter().any(|e| e.path == "中文目录/测试文档.md"));

    // 4. Rollback modified tracked file & untracked file
    let untracked_full = root.join("中文目录").join("未跟踪文档.md");
    git_rollback(
        root_str.clone(),
        vec!["中文目录/测试文档.md".to_string()],
        vec!["中文目录/未跟踪文档.md".to_string()],
    )
    .await
    .unwrap();
    let restored = fs::read_to_string(root.join("中文目录").join("测试文档.md")).unwrap();
    assert!(restored.contains("第二版内容"), "tracked file should be rolled back to HEAD");
    assert!(!untracked_full.exists(), "untracked file should be removed by rollback");
    #[cfg(target_os = "windows")]
    {
        let _ = verify_and_purge_from_recycle_bin(&untracked_full);
    }

    // 5. Commit & Amend & Last Commit Message
    let log_before = git_log(root_str.clone(), 0, 50, None, Some("HEAD".to_string()))
        .await
        .unwrap();
    assert_eq!(log_before.len(), 2);
    let all_before = git_log(root_str.clone(), 0, 50, None, None).await.unwrap();
    assert!(all_before.len() >= 3, "unfiltered log (--all) includes other branches");

    let commit_short = git_commit(root_str.clone(), "feat: 提交已暂存中文文档".to_string(), false)
        .await
        .unwrap();
    assert!(!commit_short.is_empty());
    assert_eq!(
        git_last_commit_message(root_str.clone()).await.unwrap(),
        "feat: 提交已暂存中文文档"
    );

    let amended_short = git_commit(
        root_str.clone(),
        "feat: 提交已暂存中文文档 (amended)".to_string(),
        true,
    )
    .await
    .unwrap();
    assert!(!amended_short.is_empty());
    assert_eq!(
        git_last_commit_message(root_str.clone()).await.unwrap(),
        "feat: 提交已暂存中文文档 (amended)"
    );

    // 6. Log (full + filtered) & commit files (no octal escapes)
    let log_after = git_log(root_str.clone(), 0, 50, None, Some("HEAD".to_string()))
        .await
        .unwrap();
    assert_eq!(log_after.len(), 3, "amend must not add an extra commit");
    assert_eq!(log_after[0].message, "feat: 提交已暂存中文文档 (amended)");

    let filtered = git_log(root_str.clone(), 0, 50, Some("amended".to_string()), None)
        .await
        .unwrap();
    assert_eq!(filtered.len(), 1);

    let cfiles = git_commit_files(root_str.clone(), log_after[0].hash.clone())
        .await
        .unwrap();
    assert_eq!(cfiles.len(), 1);
    assert_eq!(cfiles[0].path, "中文目录/已暂存文档.md");
    assert_no_octal_escape(&cfiles[0].path);

    // Commit image diff on initial commit
    let init_hash = log_after.last().unwrap().hash.clone();
    let img_diff = git_diff_content(
        root_str.clone(),
        "中文目录/assets/pic.png".to_string(),
        false,
        Some(init_hash),
    )
    .await
    .unwrap();
    assert!(img_diff.is_image);
    assert!(img_diff
        .new_image_url
        .as_deref()
        .unwrap_or("")
        .starts_with("data:image/png;base64,"));

    // 7. Branches: list, create, switch
    let branches = git_branches(root_str.clone()).await.unwrap();
    assert!(branches.len() >= 2);
    assert!(branches.iter().any(|b| b.name == default_branch && b.current));
    assert!(branches.iter().any(|b| b.name == "feature/extra-branch" && !b.current));

    git_create_branch(root_str.clone(), "test/e2e-branch".to_string(), None, Some(true))
        .await
        .unwrap();
    let st_branch = git_status(root_str.clone()).await.unwrap();
    assert_eq!(st_branch.branch, "test/e2e-branch");

    git_checkout(root_str.clone(), "feature/extra-branch".to_string())
        .await
        .unwrap();
    assert!(root.join("branch_note.md").exists());

    git_checkout(root_str.clone(), default_branch.clone())
        .await
        .unwrap();
    assert_eq!(git_status(root_str).await.unwrap().branch, default_branch);
}

#[cfg(target_os = "windows")]
#[test]
fn e2e_4_windows_conpty_spawn_exec_and_zero_zombies() {
    let sandbox = TempSandbox::new("conpty");
    let root_str = sandbox.root_str();
    let manager = PtyManager::default();

    // 1. Test cmd.exe over real Windows ConPTY
    let cmd_out = Arc::new(Mutex::new(String::new()));
    let cmd_out_cb = cmd_out.clone();
    let cmd_id = manager
        .spawn_with_callbacks(
            "cmd",
            &root_str,
            120,
            30,
            move |_id, chunk| {
                if let Ok(mut buf) = cmd_out_cb.lock() {
                    buf.push_str(&chunk);
                }
            },
            |_id, _code| {},
        )
        .expect("failed to spawn cmd ConPTY");

    let cmd_pid = manager.pid(&cmd_id).expect("cmd ConPTY must have an OS PID");
    assert_eq!(manager.active_count(), 1);

    manager.resize(&cmd_id, 100, 25).expect("resize cmd ConPTY failed");
    manager
        .write(&cmd_id, "echo HOUXUE_CMD_CONPTY_OK_2026\r\n")
        .expect("write to cmd ConPTY failed");

    let deadline = Instant::now() + Duration::from_secs(10);
    let mut saw_cmd_marker = false;
    while Instant::now() < deadline {
        if cmd_out
            .lock()
            .unwrap()
            .contains("HOUXUE_CMD_CONPTY_OK_2026")
        {
            saw_cmd_marker = true;
            break;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    assert!(
        saw_cmd_marker,
        "cmd ConPTY did not produce expected marker; captured: {}",
        cmd_out.lock().unwrap()
    );

    manager.kill(&cmd_id).expect("kill cmd ConPTY failed");
    assert_eq!(manager.active_count(), 0);

    #[cfg(target_os = "windows")]
    {
        let cleanup_deadline = Instant::now() + Duration::from_secs(5);
        while Instant::now() < cleanup_deadline && is_process_or_descendant_alive(cmd_pid) {
            std::thread::sleep(Duration::from_millis(100));
        }
        assert!(
            !is_process_or_descendant_alive(cmd_pid),
            "zombie cmd process or child remained for PID {cmd_pid}"
        );
    }

    // 2. Test powershell.exe over real Windows ConPTY + kill_all()
    let ps_out = Arc::new(Mutex::new(String::new()));
    let ps_out_cb = ps_out.clone();
    let ps_id = manager
        .spawn_with_callbacks(
            "powershell",
            &root_str,
            120,
            30,
            move |_id, chunk| {
                if let Ok(mut buf) = ps_out_cb.lock() {
                    buf.push_str(&chunk);
                }
            },
            |_id, _code| {},
        )
        .expect("failed to spawn powershell ConPTY");

    let ps_pid = manager
        .pid(&ps_id)
        .expect("powershell ConPTY must have an OS PID");

    manager
        .write(&ps_id, "Write-Output 'HOUXUE_PS_CONPTY_OK_2026'\r\n")
        .expect("write to powershell ConPTY failed");

    let ps_deadline = Instant::now() + Duration::from_secs(15);
    let mut saw_ps_marker = false;
    while Instant::now() < ps_deadline {
        if ps_out
            .lock()
            .unwrap()
            .contains("HOUXUE_PS_CONPTY_OK_2026")
        {
            saw_ps_marker = true;
            break;
        }
        std::thread::sleep(Duration::from_millis(150));
    }
    assert!(
        saw_ps_marker,
        "powershell ConPTY did not produce expected marker; captured: {}",
        ps_out.lock().unwrap()
    );

    manager.kill_all();
    assert_eq!(manager.active_count(), 0);

    #[cfg(target_os = "windows")]
    {
        let cleanup_deadline = Instant::now() + Duration::from_secs(5);
        while Instant::now() < cleanup_deadline && is_process_or_descendant_alive(ps_pid) {
            std::thread::sleep(Duration::from_millis(100));
        }
        assert!(
            !is_process_or_descendant_alive(ps_pid),
            "zombie powershell process or child remained for PID {ps_pid}"
        );
    }
}

#[cfg(not(target_os = "windows"))]
#[test]
fn e2e_4_unix_pty_spawn_exec_and_cleanup() {
    let sandbox = TempSandbox::new("unix-pty");
    let root_str = sandbox.root_str();
    let manager = PtyManager::default();

    let out = Arc::new(Mutex::new(String::new()));
    let out_cb = out.clone();
    let pty_id = manager
        .spawn_with_callbacks(
            "sh",
            &root_str,
            120,
            30,
            move |_id, chunk| {
                if let Ok(mut buf) = out_cb.lock() {
                    buf.push_str(&chunk);
                }
            },
            |_id, _code| {},
        )
        .expect("failed to spawn sh PTY");

    assert!(manager.pid(&pty_id).is_some(), "sh PTY must have an OS PID");
    assert_eq!(manager.active_count(), 1);

    manager.resize(&pty_id, 100, 25).expect("resize sh PTY failed");
    manager
        .write(&pty_id, "echo HOUXUE_UNIX_PTY_OK_2026\n")
        .expect("write to sh PTY failed");

    let deadline = Instant::now() + Duration::from_secs(10);
    let mut saw_marker = false;
    while Instant::now() < deadline {
        if out.lock().unwrap().contains("HOUXUE_UNIX_PTY_OK_2026") {
            saw_marker = true;
            break;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    assert!(
        saw_marker,
        "sh PTY did not produce expected marker; captured: {}",
        out.lock().unwrap()
    );

    manager.kill_all();
    assert_eq!(manager.active_count(), 0);
}

#[test]
fn e2e_5_watcher_debounce_and_session_persistence() {
    let sandbox = TempSandbox::new("watcher-session");
    let root = sandbox.path();
    let root_str = sandbox.root_str();

    // --- Part A: File Watcher Debounce & SelfWriteGuard ---
    let cn_dir = root.join("中文目录");
    fs::create_dir_all(&cn_dir).unwrap();
    let target_file = cn_dir.join("监听测试.md");
    fs::write(&target_file, "initial").unwrap();

    let watcher = WatcherState::default();
    let guard = SelfWriteGuard::default();
    let events: Arc<Mutex<Vec<(Vec<String>, bool)>>> = Arc::new(Mutex::new(Vec::new()));
    let events_cb = events.clone();

    watcher
        .watch_with_callback(&root_str, guard.clone(), move |paths, git_dirty, rescan| {
            if let Ok(mut list) = events_cb.lock() {
                list.push((paths, git_dirty));
                let _ = rescan;
            }
        })
        .expect("failed to start watcher");

    // Let OS watcher initialize
    std::thread::sleep(Duration::from_millis(250));
    events.lock().unwrap().clear();

    // 10 rapid external writes within ~50ms should coalesce via 300ms debouncer
    for i in 0..10 {
        fs::write(&target_file, format!("rapid-write-{i}")).unwrap();
        std::thread::sleep(Duration::from_millis(5));
    }

    // Wait for 300ms debounce window to flush
    let wait_deadline = Instant::now() + Duration::from_secs(3);
    while Instant::now() < wait_deadline {
        if !events.lock().unwrap().is_empty() {
            std::thread::sleep(Duration::from_millis(450));
            break;
        }
        std::thread::sleep(Duration::from_millis(50));
    }

    {
        let captured = events.lock().unwrap();
        assert!(
            !captured.is_empty(),
            "watcher must emit at least one debounced batch after rapid writes"
        );
        assert!(
            captured.len() <= 3,
            "10 rapid writes should coalesce into <= 3 debounced batches, got {}",
            captured.len()
        );
        let saw_target = captured.iter().any(|(paths, git_dirty)| {
            *git_dirty && paths.iter().any(|p| p.contains("监听测试.md"))
        });
        assert!(
            saw_target,
            "debounced event must include 监听测试.md and git_dirty=true; got {:?}",
            *captured
        );
    }

    // Self-write suppression via SelfWriteGuard
    events.lock().unwrap().clear();
    write_file_inner(
        &target_file.to_string_lossy(),
        "self-written-content",
        &guard,
    )
    .unwrap();
    std::thread::sleep(Duration::from_millis(700));
    {
        let captured = events.lock().unwrap();
        let leaked_self_write = captured
            .iter()
            .any(|(paths, _)| paths.iter().any(|p| p.contains("监听测试.md")));
        assert!(
            !leaked_self_write,
            "SelfWriteGuard must suppress fs:changed for recent self-write"
        );
    }

    watcher.stop();

    // --- Part B: Session Persistence (isolated temp path, never touches user config) ---
    let session_path = root.join("config").join("session.json");
    assert_eq!(load_session_from_path(&session_path).unwrap(), None);

    let initial_session = SessionState {
        last_workspace: Some(root.join("中文目录").to_string_lossy().to_string()),
        recent_workspaces: vec![root_str.clone()],
        open_tabs: vec![target_file.to_string_lossy().to_string()],
        active_tab_path: Some(target_file.to_string_lossy().to_string()),
        left_width: 260.0,
        bottom_height: 280.0,
        left_open: true,
        left_tab: "project".to_string(),
        bottom_open: true,
        bottom_tab: "git".to_string(),
        markdown_mode: "split".to_string(),
        preview_centered: true,
        ..SessionState::default()
    };

    save_session_to_path(&session_path, &initial_session).unwrap();
    let loaded = load_session_from_path(&session_path).unwrap().unwrap();
    assert_eq!(loaded, initial_session);

    // Overwrite existing session (tests atomic tmp->rename replacement on Windows)
    let mut updated_session = initial_session.clone();
    updated_session.bottom_tab = "terminal".to_string();
    updated_session.markdown_mode = "preview".to_string();
    updated_session.preview_centered = false;
    save_session_to_path(&session_path, &updated_session).unwrap();

    let reloaded = load_session_from_path(&session_path).unwrap().unwrap();
    assert_eq!(reloaded, updated_session);
}

#[tokio::test]
async fn e2e_6_large_file_virtual_mode_and_thousands_files_project() {
    use std::io::Write;

    let sandbox = TempSandbox::new("scale");
    let root = sandbox.path();
    let root_str = sandbox.root_str();

    // 1. Create a 12MB text log file (> 10MB virtual threshold) with ~200,000 lines
    let big_log = root.join("server_huge.log");
    {
        let mut f = fs::File::create(&big_log).unwrap();
        let line_payload = "2026-12-08 INFO [worker] processing batch item payload_ok\n";
        for i in 1..=200_000 {
            if i == 150_000 {
                writeln!(f, "2026-12-08 ERROR [needle] CRITICAL_NEEDLE_150000").unwrap();
            } else {
                f.write_all(line_payload.as_bytes()).unwrap();
            }
        }
    }

    // read_file_sync must NOT load 12MB into content; must return is_virtual=true immediately
    let payload = read_file_sync(big_log.to_string_lossy().to_string()).unwrap();
    assert!(payload.is_virtual, ">10MB text file must open in virtual mode");
    assert!(payload.is_large);
    assert!(!payload.is_binary);
    assert!(payload.content.is_empty(), "virtual file payload must keep content empty");
    assert!(payload.size > 10 * 1024 * 1024);

    // 2. Create 2,000 files across 20 directories to verify parallel indexing & search speed
    for d in 0..20 {
        let sub = root.join(format!("pkg_{d:02}"));
        fs::create_dir_all(&sub).unwrap();
        for f_idx in 0..100 {
            let name = if d == 13 && f_idx == 77 {
                "SuperFastWidgetController.tsx".to_string()
            } else {
                format!("module_{d:02}_{f_idx:03}.ts")
            };
            let content = if d == 13 && f_idx == 77 {
                "export const marker = 'SCALE_PROJECT_HIT';\n"
            } else {
                "export const v = 1;\n"
            };
            fs::write(sub.join(name), content).unwrap();
        }
    }

    let idx = WorkspaceIndexState::default();
    let cancel = SearchCancelState::default();

    // Parallel index + CamelCase Quick Open with :line
    let qo = search_workspace_files_sync(&idx, &root_str, "SFWC:88", 20, &[]);
    assert!(qo.total_indexed >= 2001);
    assert_eq!(qo.jump_line, Some(88));
    assert_eq!(
        qo.items[0].relative_path,
        "pkg_13/SuperFastWidgetController.tsx"
    );

    // Parallel Global Search skips >10MB server_huge.log by default and reports skipped_large_files=1
    let res = search_in_files_sync(
        &root_str,
        "SCALE_PROJECT_HIT",
        true,
        false,
        true,
        Some("*.tsx"),
        false,
        &cancel,
        0,
    )
    .unwrap();
    assert_eq!(res.files.len(), 1);
    assert_eq!(
        res.files[0].relative_path,
        "pkg_13/SuperFastWidgetController.tsx"
    );

    // Parallel Global Search with include_large_files=true streams 12MB log and finds line 150,000
    let big_hit = search_in_files_sync(
        &root_str,
        "CRITICAL_NEEDLE_150000",
        true,
        false,
        false,
        Some("*.log"),
        true,
        &cancel,
        0,
    )
    .unwrap();
    assert_eq!(big_hit.files.len(), 1);
    assert_eq!(big_hit.files[0].relative_path, "server_huge.log");
    assert_eq!(big_hit.files[0].matches[0].line, 150_000);
}

fn run_git_raw(root: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .args(args)
        .current_dir(root)
        .output()
        .expect("failed to execute git");
    assert!(
        out.status.success(),
        "git {:?} failed: {}",
        args,
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

#[tokio::test]
async fn e2e_10_git_create_branch_from_branch_and_commit() {
    let sandbox = TempSandbox::new("branch-startpoint");
    let root = sandbox.path();
    let root_str = sandbox.root_str();

    git_init(root_str.clone()).await.unwrap();
    run_git_raw(root, &["config", "user.name", "E2E Tester"]);
    run_git_raw(root, &["config", "user.email", "e2e@houxue.local"]);

    fs::write(root.join("doc.txt"), "v1\n").unwrap();
    git_stage(root_str.clone(), vec!["doc.txt".to_string()])
        .await
        .unwrap();
    git_commit(root_str.clone(), "commit 1".to_string(), false)
        .await
        .unwrap();
    let c1_hash = run_git_raw(root, &["rev-parse", "HEAD"]);

    fs::write(root.join("doc.txt"), "v2\n").unwrap();
    git_stage(root_str.clone(), vec!["doc.txt".to_string()])
        .await
        .unwrap();
    git_commit(root_str.clone(), "commit 2".to_string(), false)
        .await
        .unwrap();
    let default_branch = git_status(root_str.clone()).await.unwrap().branch;

    // 1. Create branch from commit 1 WITHOUT checkout -> stays on default_branch
    git_create_branch(
        root_str.clone(),
        "from-c1-no-checkout".to_string(),
        Some(c1_hash.clone()),
        Some(false),
    )
    .await
    .unwrap();
    let st = git_status(root_str.clone()).await.unwrap();
    assert_eq!(st.branch, default_branch);
    assert_eq!(
        run_git_raw(root, &["rev-parse", "from-c1-no-checkout"]),
        c1_hash
    );

    // 2. Create branch from another branch WITH checkout -> switches to new branch at c1
    git_create_branch(
        root_str.clone(),
        "from-branch-checkout".to_string(),
        Some("from-c1-no-checkout".to_string()),
        Some(true),
    )
    .await
    .unwrap();
    let st2 = git_status(root_str.clone()).await.unwrap();
    assert_eq!(st2.branch, "from-branch-checkout");
    assert_eq!(fs::read_to_string(root.join("doc.txt")).unwrap().trim(), "v1");
}

#[tokio::test]
async fn e2e_11_git_merge_rebase_and_conflict_resolution() {
    let sandbox = TempSandbox::new("merge-rebase-conflict");
    let root = sandbox.path();
    let root_str = sandbox.root_str();

    git_init(root_str.clone()).await.unwrap();
    run_git_raw(root, &["config", "user.name", "E2E Tester"]);
    run_git_raw(root, &["config", "user.email", "e2e@houxue.local"]);

    fs::write(root.join("shared.txt"), "base\n").unwrap();
    git_stage(root_str.clone(), vec!["shared.txt".to_string()])
        .await
        .unwrap();
    git_commit(root_str.clone(), "base commit".to_string(), false)
        .await
        .unwrap();
    let main_branch = git_status(root_str.clone()).await.unwrap().branch;

    // Clean --no-ff merge test
    git_create_branch(root_str.clone(), "feat/clean".to_string(), None, Some(true))
        .await
        .unwrap();
    fs::write(root.join("clean.txt"), "clean feature\n").unwrap();
    git_stage(root_str.clone(), vec!["clean.txt".to_string()])
        .await
        .unwrap();
    git_commit(root_str.clone(), "add clean".to_string(), false)
        .await
        .unwrap();
    git_checkout(root_str.clone(), main_branch.clone())
        .await
        .unwrap();
    let no_ff_res = git_merge(
        root_str.clone(),
        "feat/clean".to_string(),
        Some(true),
        Some(false),
        Some(false),
        Some(false),
    )
    .await
    .unwrap();
    assert_eq!(no_ff_res.status, "ok");
    assert!(root.join("clean.txt").exists());

    // Prepare diverging branches with real conflict on shared.txt
    git_create_branch(
        root_str.clone(),
        "feat/conflict".to_string(),
        None,
        Some(true),
    )
    .await
    .unwrap();
    fs::write(root.join("shared.txt"), "from feature\n").unwrap();
    git_stage(root_str.clone(), vec!["shared.txt".to_string()])
        .await
        .unwrap();
    git_commit(root_str.clone(), "feature edit".to_string(), false)
        .await
        .unwrap();

    git_checkout(root_str.clone(), main_branch.clone())
        .await
        .unwrap();
    fs::write(root.join("shared.txt"), "from main\n").unwrap();
    git_stage(root_str.clone(), vec!["shared.txt".to_string()])
        .await
        .unwrap();
    git_commit(root_str.clone(), "main edit".to_string(), false)
        .await
        .unwrap();

    // 1. Merge conflict -> detect merging state -> abort
    let conflict_merge = git_merge(
        root_str.clone(),
        "feat/conflict".to_string(),
        None,
        None,
        None,
        None,
    )
    .await
    .unwrap();
    assert_eq!(conflict_merge.status, "conflict");
    assert!(conflict_merge.conflicts.contains(&"shared.txt".to_string()));
    let st_merging = git_status(root_str.clone()).await.unwrap();
    assert_eq!(st_merging.operation_state, "merging");
    assert!(st_merging.conflicts.contains(&"shared.txt".to_string()));

    let abort_res = git_merge_action(root_str.clone(), "abort".to_string())
        .await
        .unwrap();
    assert_eq!(abort_res.status, "ok");
    assert_eq!(
        git_status(root_str.clone()).await.unwrap().operation_state,
        "none"
    );
    assert_eq!(
        fs::read_to_string(root.join("shared.txt")).unwrap().trim(),
        "from main"
    );

    // 2. Re-merge -> resolve with theirs -> continue
    let conflict_merge2 = git_merge(
        root_str.clone(),
        "feat/conflict".to_string(),
        None,
        None,
        None,
        None,
    )
    .await
    .unwrap();
    assert_eq!(conflict_merge2.status, "conflict");
    git_resolve_conflict(
        root_str.clone(),
        "shared.txt".to_string(),
        "theirs".to_string(),
    )
    .await
    .unwrap();
    let cont_res = git_merge_action(root_str.clone(), "continue".to_string())
        .await
        .unwrap();
    assert_eq!(cont_res.status, "ok");
    assert_eq!(
        git_status(root_str.clone()).await.unwrap().operation_state,
        "none"
    );
    assert_eq!(
        fs::read_to_string(root.join("shared.txt")).unwrap().trim(),
        "from feature"
    );

    // 3. Rebase conflict -> detect rebasing -> abort -> re-rebase -> resolve ours -> continue
    git_checkout(root_str.clone(), "feat/conflict".to_string())
        .await
        .unwrap();
    fs::write(root.join("shared.txt"), "feature rebase edit\n").unwrap();
    git_stage(root_str.clone(), vec!["shared.txt".to_string()])
        .await
        .unwrap();
    git_commit(root_str.clone(), "feature rebase commit".to_string(), false)
        .await
        .unwrap();

    git_checkout(root_str.clone(), main_branch.clone())
        .await
        .unwrap();
    fs::write(root.join("shared.txt"), "main rebase target\n").unwrap();
    git_stage(root_str.clone(), vec!["shared.txt".to_string()])
        .await
        .unwrap();
    git_commit(root_str.clone(), "main rebase commit".to_string(), false)
        .await
        .unwrap();

    git_checkout(root_str.clone(), "feat/conflict".to_string())
        .await
        .unwrap();
    let reb_conflict = git_rebase(root_str.clone(), main_branch.clone(), Some(false))
        .await
        .unwrap();
    assert_eq!(reb_conflict.status, "conflict");
    let st_rebasing = git_status(root_str.clone()).await.unwrap();
    assert_eq!(st_rebasing.operation_state, "rebasing");
    assert!(st_rebasing.conflicts.contains(&"shared.txt".to_string()));

    let reb_abort = git_rebase_action(root_str.clone(), "abort".to_string())
        .await
        .unwrap();
    assert_eq!(reb_abort.status, "ok");
    assert_eq!(
        git_status(root_str.clone()).await.unwrap().operation_state,
        "none"
    );

    let reb_conflict2 = git_rebase(root_str.clone(), main_branch.clone(), Some(false))
        .await
        .unwrap();
    assert_eq!(reb_conflict2.status, "conflict");
    git_resolve_conflict(
        root_str.clone(),
        "shared.txt".to_string(),
        "ours".to_string(),
    )
    .await
    .unwrap();
    let reb_cont = git_rebase_action(root_str.clone(), "continue".to_string())
        .await
        .unwrap();
    assert_eq!(reb_cont.status, "ok");
    assert_eq!(
        git_status(root_str.clone()).await.unwrap().operation_state,
        "none"
    );
}
