//! In-process Git engine backed by libgit2 (`git2` crate).
//!
//! Mobile targets cannot shell out to a system `git` binary, so every command
//! exposed by [`crate::git`] needs a libgit2 counterpart here. The Windows
//! desktop build keeps using the CLI implementation; both are expected to
//! satisfy the same behaviour tests.

use crate::git::{
    has_binary_null, is_image_rel, is_safe_relative_subpath, join_rel_path, mime_for_rel,
    parse_stash_subject, split_name_dir, BranchInfo, CommitEntry, CommitFileEntry, GitDiffPayload,
    GitFileEntry, GitOpOutcome, GitPushPreview, GitStashEntry, GitStatusPayload,
    MAX_DIFF_TEXT_BYTES,
};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use git2::{
    build::CheckoutBuilder, BranchType, Commit, Delta, DiffOptions, ObjectType, Oid, Repository,
    ResetType, Sort, Status, StatusOptions,
};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const SHORT_HASH_LEN: usize = 7;

fn now_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn open_repo(root: &str) -> Result<Repository, String> {
    Repository::discover(root).map_err(|e| format!("打开 Git 仓库失败: {e}"))
}

fn empty_status() -> GitStatusPayload {
    GitStatusPayload {
        is_repo: false,
        branch: String::new(),
        ahead: 0,
        behind: 0,
        staged: Vec::new(),
        unstaged: Vec::new(),
        operation_state: "none".to_string(),
        conflicts: Vec::new(),
    }
}

fn make_entry(path: &str, status: &str, staged: bool, untracked: bool) -> GitFileEntry {
    let (name, dir) = split_name_dir(path);
    GitFileEntry {
        path: path.to_string(),
        name,
        dir,
        status: status.to_string(),
        staged,
        untracked,
    }
}

/// Maps the index (staged) half of a libgit2 status bitfield onto the single
/// letter codes the UI consumes. Mirrors `map_xy_status` on the CLI side.
fn index_status(flags: Status) -> Option<&'static str> {
    if flags.contains(Status::INDEX_NEW) {
        Some("A")
    } else if flags.contains(Status::INDEX_MODIFIED) {
        Some("M")
    } else if flags.contains(Status::INDEX_DELETED) {
        Some("D")
    } else if flags.contains(Status::INDEX_RENAMED) {
        Some("R")
    } else if flags.contains(Status::INDEX_TYPECHANGE) {
        Some("M")
    } else {
        None
    }
}

/// Maps the worktree (unstaged) half of a libgit2 status bitfield.
fn worktree_status(flags: Status) -> Option<&'static str> {
    if flags.contains(Status::WT_MODIFIED) {
        Some("M")
    } else if flags.contains(Status::WT_DELETED) {
        Some("D")
    } else if flags.contains(Status::WT_RENAMED) {
        Some("R")
    } else if flags.contains(Status::WT_TYPECHANGE) {
        Some("M")
    } else {
        None
    }
}

fn head_summary(repo: &Repository) -> (String, u32, u32) {
    if repo.head_detached().unwrap_or(false) {
        return ("HEAD".to_string(), 0, 0);
    }
    let head = match repo.head() {
        Ok(h) => h,
        Err(_) => return (String::new(), 0, 0),
    };
    let branch = head.shorthand().unwrap_or("HEAD").to_string();

    let counts = (|| -> Option<(u32, u32)> {
        let reference = repo.head().ok()?;
        let local = git2::Branch::wrap(reference);
        let upstream = local.upstream().ok()?;
        let local_oid = local.get().target()?;
        let upstream_oid = upstream.get().target()?;
        repo.graph_ahead_behind(local_oid, upstream_oid)
            .ok()
            .map(|(a, b)| (a as u32, b as u32))
    })()
    .unwrap_or((0, 0));

    (branch, counts.0, counts.1)
}

/// Working tree status, equivalent to `git status --porcelain=v2 --branch -z`.
pub fn status(root: &str) -> Result<GitStatusPayload, String> {
    let repo = match open_repo(root) {
        Ok(r) => r,
        Err(_) => return Ok(empty_status()),
    };

    let mut opts = StatusOptions::new();
    opts.include_untracked(true)
        .recurse_untracked_dirs(true)
        .include_ignored(false)
        .renames_head_to_index(true)
        .renames_index_to_workdir(true);

    let statuses = repo
        .statuses(Some(&mut opts))
        .map_err(|e| format!("读取工作区状态失败: {e}"))?;

    let mut staged = Vec::new();
    let mut unstaged = Vec::new();
    let mut conflicts = Vec::new();

    for entry in statuses.iter() {
        let flags = entry.status();
        let raw = entry.path().unwrap_or("").replace('\\', "/");
        if raw.is_empty() {
            continue;
        }

        // A conflicted entry also carries INDEX_*/WT_* bits; report it once as
        // a single "C" row like the porcelain "u " record does.
        if flags.contains(Status::CONFLICTED) {
            conflicts.push(raw.clone());
            unstaged.push(make_entry(&raw, "C", false, false));
            continue;
        }

        if flags.contains(Status::WT_NEW) {
            unstaged.push(make_entry(&raw, "A", false, true));
            continue;
        }

        if let Some(code) = index_status(flags) {
            staged.push(make_entry(&raw, code, true, false));
        }
        if let Some(code) = worktree_status(flags) {
            unstaged.push(make_entry(&raw, code, false, false));
        }
    }

    let operation_state = match repo.state() {
        git2::RepositoryState::Merge => "merging",
        git2::RepositoryState::Rebase
        | git2::RepositoryState::RebaseInteractive
        | git2::RepositoryState::RebaseMerge => "rebasing",
        git2::RepositoryState::CherryPick | git2::RepositoryState::CherryPickSequence => {
            "cherry-picking"
        }
        git2::RepositoryState::Revert | git2::RepositoryState::RevertSequence => "reverting",
        _ => "none",
    }
    .to_string();

    let (branch, ahead, behind) = head_summary(&repo);
    Ok(GitStatusPayload {
        is_repo: true,
        branch,
        ahead,
        behind,
        staged,
        unstaged,
        operation_state,
        conflicts,
    })
}

fn plural(value: u32, unit: &str) -> String {
    if value == 1 {
        format!("1 {unit} ago")
    } else {
        format!("{value} {unit}s ago")
    }
}

/// Approximates `git log --pretty=%ar` (relative time) closely enough for the
/// UI; git's own date.c buckets differ by a few days at the boundaries.
fn relative_time(timestamp: i64, now: i64) -> String {
    let diff = now.saturating_sub(timestamp).max(0) as u32;
    if diff < 60 {
        return plural(diff, "second");
    }
    let minutes = diff / 60;
    if minutes < 60 {
        return plural(minutes, "minute");
    }
    let hours = minutes / 60;
    if hours < 24 {
        return plural(hours, "hour");
    }
    let days = hours / 24;
    if days < 7 {
        return plural(days, "day");
    }
    if days < 30 {
        return plural(days / 7, "week");
    }
    let months = days / 30;
    if months < 12 {
        return plural(months, "month");
    }
    plural((days / 365).max(1), "year")
}

fn split_subject_body(raw: &str) -> (String, Option<String>) {
    let trimmed = raw.trim_end();
    match trimmed.split_once('\n') {
        Some((subject, rest)) => {
            let body = rest.trim();
            (
                subject.trim().to_string(),
                if body.is_empty() {
                    None
                } else {
                    Some(body.to_string())
                },
            )
        }
        None => (trimmed.trim().to_string(), None),
    }
}

/// Approximates `%D`: `HEAD -> main, origin/main, tag: v1.0`.
fn describe_refs(repo: &Repository, oid: Oid) -> Option<String> {
    let mut parts: Vec<String> = Vec::new();

    if let Ok(head) = repo.head() {
        if head.target() == Some(oid) {
            if let Some(name) = head.shorthand() {
                parts.push(format!("HEAD -> {name}"));
            }
        }
    }

    if let Ok(refs) = repo.references() {
        for reference in refs.flatten() {
            if reference.target() != Some(oid) {
                continue;
            }
            let Some(full) = reference.name() else {
                continue;
            };
            let short = reference.shorthand().unwrap_or(full);
            if full.starts_with("refs/tags/") {
                parts.push(format!("tag: {short}"));
            } else if full.starts_with("refs/remotes/") {
                if !short.ends_with("/HEAD") {
                    parts.push(short.to_string());
                }
            } else if full.starts_with("refs/heads/")
                && !parts.iter().any(|p| p.ends_with(&format!("-> {short}")))
            {
                parts.push(short.to_string());
            }
        }
    }

    if parts.is_empty() {
        None
    } else {
        Some(parts.join(", "))
    }
}

fn commit_entry(repo: &Repository, commit: &Commit, now: i64) -> CommitEntry {
    let hash = commit.id().to_string();
    let short_hash: String = hash.chars().take(SHORT_HASH_LEN).collect();
    let author = commit.author();
    let seconds = commit.time().seconds();
    let (message, body) = split_subject_body(commit.message().unwrap_or(""));

    let parents = commit.parent_ids().map(|id| id.to_string()).collect();

    CommitEntry {
        hash,
        short_hash,
        author: author.name().unwrap_or("").to_string(),
        email: author.email().map(str::to_string),
        date: relative_time(seconds, now),
        timestamp: Some(seconds),
        message,
        body,
        refs: describe_refs(repo, commit.id()),
        parents,
    }
}

/// Commit history, equivalent to `git log --skip=N --max-count=M [--all|branch]`.
///
/// `filter` matches the full commit message as a case-insensitive substring,
/// mirroring `--grep --fixed-strings --regexp-ignore-case`.
pub fn log(
    root: &str,
    skip: usize,
    limit: usize,
    filter: Option<&str>,
    branch: Option<&str>,
) -> Result<Vec<CommitEntry>, String> {
    let repo = match open_repo(root) {
        Ok(r) => r,
        Err(_) => return Ok(Vec::new()),
    };
    if limit == 0 || repo.is_empty().unwrap_or(false) {
        return Ok(Vec::new());
    }

    let mut walk = repo.revwalk().map_err(|e| format!("遍历提交失败: {e}"))?;
    // Topological first: commits created within the same second share a commit
    // time, and a child must still sort before its parent.
    walk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME)
        .map_err(|e| format!("设置排序失败: {e}"))?;

    match branch.map(str::trim).filter(|b| !b.is_empty() && !b.starts_with('-')) {
        Some(name) => {
            let obj = repo
                .revparse_single(name)
                .map_err(|e| format!("无法解析分支 {name}: {e}"))?;
            walk.push(obj.id())
                .map_err(|e| format!("无法从 {name} 开始遍历: {e}"))?;
        }
        None => {
            walk.push_glob("refs/heads/*")
                .map_err(|e| format!("无法遍历本地分支: {e}"))?;
            walk.push_glob("refs/remotes/*")
                .map_err(|e| format!("无法遍历远端分支: {e}"))?;
            walk.push_glob("refs/tags/*")
                .map_err(|e| format!("无法遍历标签: {e}"))?;
            let _ = walk.push_head();
        }
    }

    let needle = filter
        .map(str::trim)
        .filter(|f| !f.is_empty())
        .map(|f| f.to_lowercase());
    let now = now_secs();

    let mut out = Vec::new();
    let mut skipped = 0usize;

    for oid in walk {
        let Ok(oid) = oid else { continue };
        let Ok(commit) = repo.find_commit(oid) else {
            continue;
        };

        if let Some(ref needle) = needle {
            if !commit.message().unwrap_or("").to_lowercase().contains(needle) {
                continue;
            }
        }

        if skipped < skip {
            skipped += 1;
            continue;
        }

        out.push(commit_entry(&repo, &commit, now));
        if out.len() >= limit {
            break;
        }
    }

    Ok(out)
}

/// Full message (subject + body) of HEAD; empty when the repo has no commits.
pub fn last_commit_message(root: &str) -> String {
    let Ok(repo) = open_repo(root) else {
        return String::new();
    };
    let Ok(head) = repo.head() else {
        return String::new();
    };
    let Ok(commit) = head.peel_to_commit() else {
        return String::new();
    };
    commit.message().unwrap_or("").trim().to_string()
}

fn upstream_counts(repo: &Repository, branch: &git2::Branch<'_>) -> Option<(u32, u32)> {
    let upstream = branch.upstream().ok()?;
    let local_oid = branch.get().target()?;
    let upstream_oid = upstream.get().target()?;
    repo.graph_ahead_behind(local_oid, upstream_oid)
        .ok()
        .map(|(a, b)| (a as u32, b as u32))
}

/// Branch list, equivalent to `git branch -a` with upstream tracking.
pub fn branches(root: &str) -> Result<Vec<BranchInfo>, String> {
    let repo = match open_repo(root) {
        Ok(r) => r,
        Err(_) => return Ok(Vec::new()),
    };

    let mut local: Vec<BranchInfo> = Vec::new();
    let mut remote: Vec<BranchInfo> = Vec::new();

    if let Ok(iter) = repo.branches(None) {
        for entry in iter.flatten() {
            let (branch, kind) = entry;
            let Ok(Some(name)) = branch.name() else {
                continue;
            };
            if name.ends_with("/HEAD") {
                continue;
            }
            let is_current = branch.is_head();
            let (ahead, behind) = if kind == BranchType::Local && is_current {
                upstream_counts(&repo, &branch).unwrap_or((0, 0))
            } else {
                (0, 0)
            };
            let info = BranchInfo {
                name: name.to_string(),
                current: is_current,
                remote: kind == BranchType::Remote,
                ahead,
                behind,
            };
            if kind == BranchType::Local {
                local.push(info);
            } else {
                remote.push(info);
            }
        }
    }

    // Unborn HEAD in an empty repo: surface the initial branch name cleanly.
    if local.is_empty() {
        if let Ok(head_ref) = repo.find_reference("HEAD") {
            if let Some(target) = head_ref.symbolic_target() {
                if let Some(short) = target.strip_prefix("refs/heads/") {
                    local.push(BranchInfo {
                        name: short.to_string(),
                        current: true,
                        remote: false,
                        ahead: 0,
                        behind: 0,
                    });
                }
            }
        }
    }

    local.sort_by(|a, b| a.name.cmp(&b.name));
    remote.sort_by(|a, b| a.name.cmp(&b.name));
    local.extend(remote);
    Ok(local)
}

/// Tag names ordered like `git tag --sort=-creatordate` (newest first).
pub fn tags(root: &str) -> Result<Vec<String>, String> {
    let repo = match open_repo(root) {
        Ok(r) => r,
        Err(_) => return Ok(Vec::new()),
    };
    let Ok(names) = repo.tag_names(None) else {
        return Ok(Vec::new());
    };

    let mut entries: Vec<(i64, String)> = Vec::new();
    for name in names.iter().flatten() {
        let seconds = match repo.revparse_single(&format!("refs/tags/{name}")) {
            Ok(object) => {
                if let Ok(tag) = object.clone().into_tag() {
                    tag.tagger().map(|sig| sig.when().seconds())
                } else {
                    object.peel_to_commit().ok().map(|c| c.time().seconds())
                }
            }
            Err(_) => None,
        }
        .unwrap_or(0);
        entries.push((seconds, name.to_string()));
    }

    entries.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    Ok(entries.into_iter().map(|(_, name)| name).collect())
}

fn map_delta_status(status: Delta) -> &'static str {
    match status {
        Delta::Added => "A",
        Delta::Deleted => "D",
        Delta::Modified => "M",
        Delta::Renamed | Delta::Copied => "R",
        _ => "M",
    }
}

/// Files touched by a commit, equivalent to
/// `git show -m --first-parent --name-status <hash>`.
pub fn commit_files(root: &str, hash: &str) -> Result<Vec<CommitFileEntry>, String> {
    let repo = open_repo(root)?;
    let clean = hash.trim();
    if clean.is_empty() || clean.starts_with('-') {
        return Err("无效的提交哈希".to_string());
    }
    let oid = Oid::from_str(clean).map_err(|e| format!("无效的提交哈希: {e}"))?;
    let commit = repo
        .find_commit(oid)
        .map_err(|e| format!("找不到提交 {clean}: {e}"))?;
    let tree = commit.tree().map_err(|e| format!("读取提交树失败: {e}"))?;
    let parent_tree = commit.parent(0).ok().and_then(|p| p.tree().ok());

    let mut opts = DiffOptions::new();
    let diff = repo
        .diff_tree_to_tree(parent_tree.as_ref(), Some(&tree), Some(&mut opts))
        .map_err(|e| format!("计算提交差异失败: {e}"))?;

    let mut files = Vec::new();
    diff.foreach(
        &mut |delta, _| {
            let path = delta
                .new_file()
                .path()
                .or_else(|| delta.old_file().path())
                .map(|p| p.to_string_lossy().replace('\\', "/"))
                .unwrap_or_default();
            if !path.is_empty() {
                let (name, dir) = split_name_dir(&path);
                files.push(CommitFileEntry {
                    path,
                    name,
                    dir,
                    status: map_delta_status(delta.status()).to_string(),
                });
            }
            true
        },
        None,
        None,
        None,
    )
    .map_err(|e| format!("遍历提交文件失败: {e}"))?;

    Ok(files)
}

/// Branches containing a commit, equivalent to `git branch -a --contains <hash>`.
/// `HEAD` is prepended when the checked-out branch contains it.
pub fn commit_branches(root: &str, hash: &str) -> Result<Vec<String>, String> {
    let repo = open_repo(root)?;
    let clean = hash.trim();
    if clean.is_empty() || clean.starts_with('-') {
        return Err("无效的提交哈希".to_string());
    }
    let oid = Oid::from_str(clean).map_err(|e| format!("无效的提交哈希: {e}"))?;
    repo.find_commit(oid)
        .map_err(|e| format!("找不到提交 {clean}: {e}"))?;

    let mut local: Vec<String> = Vec::new();
    let mut remote: Vec<String> = Vec::new();
    let mut has_head = false;

    if let Ok(iter) = repo.branches(None) {
        for entry in iter.flatten() {
            let (branch, kind) = entry;
            let Ok(Some(name)) = branch.name() else {
                continue;
            };
            if name.ends_with("/HEAD") {
                continue;
            }
            let Some(target) = branch.get().target() else {
                continue;
            };
            let contains = target == oid || repo.graph_descendant_of(target, oid).unwrap_or(false);
            if !contains {
                continue;
            }
            if branch.is_head() {
                has_head = true;
            }
            if kind == BranchType::Local {
                local.push(name.to_string());
            } else {
                remote.push(name.to_string());
            }
        }
    }

    local.sort();
    remote.sort();
    let mut result: Vec<String> = local.into_iter().chain(remote).collect();
    if has_head {
        result.insert(0, "HEAD".to_string());
    }
    Ok(result)
}

// ---------------------------------------------------------------------------
// Write operations
// ---------------------------------------------------------------------------

/// `git init`
pub fn init(root: &str) -> Result<(), String> {
    Repository::init(root)
        .map(|_| ())
        .map_err(|e| format!("初始化仓库失败: {e}"))
}

/// `git add -- <paths>`. Removed files are dropped from the index instead.
pub fn stage(root: &str, paths: &[String]) -> Result<(), String> {
    if paths.is_empty() {
        return Ok(());
    }
    let repo = open_repo(root)?;
    let workdir = repo
        .workdir()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from(root));
    let mut index = repo.index().map_err(|e| format!("读取索引失败: {e}"))?;

    for raw in paths {
        let rel = raw.replace('\\', "/");
        if rel.is_empty() || rel.starts_with('-') {
            continue;
        }
        let rel_path = Path::new(&rel);
        if workdir.join(&rel).exists() {
            index
                .add_path(rel_path)
                .map_err(|e| format!("暂存 {rel} 失败: {e}"))?;
        } else {
            index
                .remove_path(rel_path)
                .map_err(|e| format!("暂存删除 {rel} 失败: {e}"))?;
        }
    }

    index.write().map_err(|e| format!("写入索引失败: {e}"))
}

/// `git reset HEAD -- <paths>`, falling back to dropping index entries when the
/// repository has no commit yet.
pub fn unstage(root: &str, paths: &[String]) -> Result<(), String> {
    if paths.is_empty() {
        return Ok(());
    }
    let repo = open_repo(root)?;
    let clean: Vec<String> = paths
        .iter()
        .map(|p| p.replace('\\', "/"))
        .filter(|p| !p.is_empty() && !p.starts_with('-'))
        .collect();
    if clean.is_empty() {
        return Ok(());
    }

    let head_oid = repo.head().ok().and_then(|h| h.target());
    match head_oid {
        Some(oid) => {
            let target = repo
                .find_object(oid, Some(ObjectType::Commit))
                .map_err(|e| format!("读取 HEAD 提交失败: {e}"))?;
            repo.reset_default(Some(&target), clean.iter().map(|s| s.as_str()))
                .map_err(|e| format!("取消暂存失败: {e}"))
        }
        None => {
            let mut index = repo.index().map_err(|e| format!("读取索引失败: {e}"))?;
            for rel in &clean {
                let _ = index.remove_path(Path::new(rel));
            }
            index.write().map_err(|e| format!("写入索引失败: {e}"))
        }
    }
}

/// `git checkout -- <paths>` for tracked files, plus deletion of untracked ones.
pub fn rollback(
    root: &str,
    paths: &[String],
    untracked_paths: &[String],
) -> Result<(), String> {
    let repo = open_repo(root)?;

    if !paths.is_empty() {
        let mut opts = CheckoutBuilder::new();
        opts.force();
        let mut matched = false;
        for raw in paths {
            let rel = raw.replace('\\', "/");
            if !rel.is_empty() && !rel.starts_with('-') {
                opts.path(&rel);
                matched = true;
            }
        }
        if matched {
            repo.checkout_index(None, Some(&mut opts))
                .map_err(|e| format!("还原已跟踪文件失败: {e}"))?;
        }
    }

    for rel in untracked_paths {
        if !is_safe_relative_subpath(rel) {
            return Err(format!("拒绝越界路径还原: {rel}"));
        }
        let full = join_rel_path(root, rel);
        if !full.exists() {
            continue;
        }
        remove_untracked(&full)?;
    }

    Ok(())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn remove_untracked(path: &Path) -> Result<(), String> {
    trash::delete(path).map_err(|e| format!("还原未跟踪文件失败: {e}"))
}

#[cfg(any(target_os = "android", target_os = "ios"))]
fn remove_untracked(path: &Path) -> Result<(), String> {
    if path.is_dir() {
        std::fs::remove_dir_all(path).map_err(|e| format!("还原未跟踪目录失败: {e}"))
    } else {
        std::fs::remove_file(path).map_err(|e| format!("还原未跟踪文件失败: {e}"))
    }
}

/// `git commit -m <message> [--amend]`, returning the short hash.
pub fn commit(root: &str, message: &str, amend: bool) -> Result<String, String> {
    let trimmed = message.trim();
    if trimmed.is_empty() {
        return Err("提交信息不能为空".to_string());
    }

    let repo = open_repo(root)?;
    let mut index = repo.index().map_err(|e| format!("读取索引失败: {e}"))?;
    let tree_id = index
        .write_tree()
        .map_err(|e| format!("写入提交树失败: {e}"))?;
    let tree = repo
        .find_tree(tree_id)
        .map_err(|e| format!("读取提交树失败: {e}"))?;
    let sig = resolve_signature(&repo)?;

    let head_commit = repo.head().ok().and_then(|h| h.peel_to_commit().ok());

    // `--amend` rewrites HEAD but keeps its parents, so the history graph holds.
    let parents: Vec<Commit> = if amend {
        head_commit
            .iter()
            .flat_map(|c| c.parents().collect::<Vec<_>>())
            .collect()
    } else {
        head_commit.iter().cloned().collect()
    };
    let parent_refs: Vec<&Commit> = parents.iter().collect();

    if amend {
        // `commit(Some("HEAD"), ..)` refuses a tip that is not the first parent,
        // which is exactly the amend case. Write the object first, then move the
        // branch ref, mirroring how git rewrites HEAD.
        let oid = repo
            .commit(None, &sig, &sig, trimmed, &tree, &parent_refs)
            .map_err(|e| format!("提交失败: {e}"))?;
        let mut head_ref = repo
            .head()
            .map_err(|e| format!("读取 HEAD 失败: {e}"))?;
        head_ref
            .set_target(oid, "commit: amend")
            .map_err(|e| format!("更新 HEAD 失败: {e}"))?;
        return Ok(oid.to_string().chars().take(SHORT_HASH_LEN).collect());
    }

    let oid = repo
        .commit(Some("HEAD"), &sig, &sig, trimmed, &tree, &parent_refs)
        .map_err(|e| format!("提交失败: {e}"))?;

    Ok(oid.to_string().chars().take(SHORT_HASH_LEN).collect())
}

/// `git checkout <branch>`, with DWIM for `origin/<branch>` like the CLI has.
pub fn checkout(root: &str, branch: &str) -> Result<(), String> {
    let clean = branch
        .trim()
        .strip_prefix("origin/")
        .unwrap_or(branch.trim())
        .to_string();
    if clean.is_empty() || clean.starts_with('-') {
        return Err("无效的分支名称".to_string());
    }

    let repo = open_repo(root)?;
    let local_ref = format!("refs/heads/{clean}");

    let oid = match repo.find_reference(&local_ref) {
        Ok(reference) => reference
            .target()
            .ok_or_else(|| format!("分支 {clean} 未指向任何提交"))?,
        Err(_) => {
            let remote_ref = format!("refs/remotes/{clean}");
            let reference = repo
                .find_reference(&remote_ref)
                .map_err(|_| format!("找不到分支 {clean}"))?;
            let oid = reference
                .target()
                .ok_or_else(|| format!("远程分支 {clean} 未指向任何提交"))?;
            let commit = repo
                .find_commit(oid)
                .map_err(|e| format!("读取远程分支提交失败: {e}"))?;
            repo.branch(&clean, &commit, false)
                .map_err(|e| format!("创建本地跟踪分支失败: {e}"))?;
            oid
        }
    };

    let object = repo
        .find_object(oid, None)
        .map_err(|e| format!("读取目标提交失败: {e}"))?;
    repo.checkout_tree(&object, Some(CheckoutBuilder::new().safe()))
        .map_err(|e| format!("检出工作区失败: {e}"))?;
    repo.set_head(&local_ref)
        .map_err(|e| format!("更新 HEAD 失败: {e}"))
}

/// `git checkout -b <name> [start_point]` or `git branch <name> [start_point]`
pub fn create_branch(
    root: &str,
    name: &str,
    start_point: Option<&str>,
    checkout: bool,
) -> Result<(), String> {
    let clean = name.trim();
    if clean.is_empty() || clean.starts_with('-') {
        return Err("无效的分支名称".to_string());
    }
    let repo = open_repo(root)?;
    let commit = match start_point.map(str::trim).filter(|s| !s.is_empty()) {
        Some(sp) => {
            if sp.starts_with('-') {
                return Err("无效的起点引用".to_string());
            }
            repo.revparse_single(sp)
                .map_err(|e| format!("找不到起点 {sp}: {e}"))?
                .peel_to_commit()
                .map_err(|e| format!("起点 {sp} 不是有效的提交: {e}"))?
        }
        None => repo
            .head()
            .map_err(|e| format!("当前仓库还没有可用的提交: {e}"))?
            .peel_to_commit()
            .map_err(|e| format!("读取 HEAD 提交失败: {e}"))?,
    };
    repo.branch(clean, &commit, false)
        .map_err(|e| format!("创建分支失败: {e}"))?;
    if checkout {
        let obj = commit.into_object();
        repo.checkout_tree(&obj, Some(CheckoutBuilder::new().safe()))
            .map_err(|e| format!("检出新分支工作区失败: {e}"))?;
        repo.set_head(&format!("refs/heads/{clean}"))
            .map_err(|e| format!("切换到新分支失败: {e}"))?;
    }
    Ok(())
}

/// `git tag [-f] [-a -m <msg>] <name> [target]`
pub fn create_tag(
    root: &str,
    name: &str,
    target: Option<&str>,
    message: Option<&str>,
    force: bool,
) -> Result<(), String> {
    let clean = name.trim();
    if clean.is_empty() || clean.starts_with('-') {
        return Err("无效的 Tag 名称".to_string());
    }
    let full_ref = format!("refs/tags/{clean}");
    if !git2::Reference::is_valid_name(&full_ref) {
        return Err(format!("Tag 名称格式不合法: {clean}"));
    }

    let repo = open_repo(root)?;
    let object = match target.map(str::trim).filter(|t| !t.is_empty()) {
        Some(t) => {
            if t.starts_with('-') {
                return Err("无效的目标提交".to_string());
            }
            repo.revparse_single(t)
                .map_err(|e| format!("无法解析目标 {t}: {e}"))?
        }
        None => repo
            .head()
            .and_then(|h| h.peel(ObjectType::Commit))
            .map_err(|e| format!("读取 HEAD 失败: {e}"))?,
    };

    if force {
        let _ = repo.tag_delete(clean);
    }

    match message.map(str::trim).filter(|m| !m.is_empty()) {
        Some(msg) => {
            let sig = resolve_signature(&repo)?;
            repo.tag(clean, &object, &sig, msg, force)
                .map(|_| ())
                .map_err(|e| format!("创建附注 Tag 失败: {e}"))
        }
        None => repo
            .tag_lightweight(clean, &object, force)
            .map(|_| ())
            .map_err(|e| format!("创建 Tag 失败: {e}")),
    }
}

/// `git tag -d <name>` (local-only; remote deletion belongs to the push path).
pub fn delete_tag(root: &str, name: &str) -> Result<(), String> {
    let clean = name.trim();
    if clean.is_empty() || clean.starts_with('-') {
        return Err("无效的 Tag 名称".to_string());
    }
    let repo = open_repo(root)?;
    repo.tag_delete(clean)
        .map_err(|e| format!("删除 Tag 失败: {e}"))
}

// ---------------------------------------------------------------------------
// Diff
// ---------------------------------------------------------------------------

fn blob_at_tree(repo: &Repository, tree: &git2::Tree<'_>, path: &str) -> Option<Vec<u8>> {
    let entry = tree.get_path(Path::new(path)).ok()?;
    let object = entry.to_object(repo).ok()?;
    Some(object.as_blob()?.content().to_vec())
}

fn head_blob(repo: &Repository, path: &str) -> Option<Vec<u8>> {
    let tree = repo.head().ok()?.peel_to_tree().ok()?;
    blob_at_tree(repo, &tree, path)
}

fn index_blob(repo: &Repository, path: &str) -> Option<Vec<u8>> {
    let index = repo.index().ok()?;
    let entry = index.get_path(Path::new(path), 0)?;
    let blob = repo.find_blob(entry.id).ok()?;
    Some(blob.content().to_vec())
}

fn large_diff(
    path: &str,
    status: &str,
    old_size: Option<u64>,
    new_size: Option<u64>,
) -> GitDiffPayload {
    GitDiffPayload {
        path: path.to_string(),
        status: status.to_string(),
        is_image: false,
        is_large: true,
        old_text: String::new(),
        new_text: String::new(),
        old_image_url: None,
        new_image_url: None,
        old_size,
        new_size,
        old_dimensions: None,
        new_dimensions: None,
    }
}

/// Full old/new contents for the diff viewer.
///
/// Modes mirror `git_diff_content`: a specific commit, the staged index vs
/// HEAD, or the working tree vs the index. Images become data URLs and anything
/// above the 1 MB / binary guard degrades to `is_large` placeholders.
pub fn diff_content(
    root: &str,
    rel_path: &str,
    staged: bool,
    commit_hash: Option<&str>,
) -> Result<GitDiffPayload, String> {
    let repo = open_repo(root)?;
    let norm = rel_path.replace('\\', "/");
    let is_image = is_image_rel(&norm);

    let (old_bytes, new_bytes) = if let Some(hash) = commit_hash {
        let clean = hash.trim();
        if clean.is_empty() || clean.starts_with('-') {
            return Err("无效的提交哈希".to_string());
        }
        let object = repo
            .revparse_single(clean)
            .map_err(|e| format!("无法解析提交 {clean}: {e}"))?;
        let commit = object
            .peel_to_commit()
            .map_err(|e| format!("{clean} 不是提交对象: {e}"))?;
        let new_tree = commit.tree().map_err(|e| format!("读取提交树失败: {e}"))?;
        let new_blob = blob_at_tree(&repo, &new_tree, &norm).unwrap_or_default();
        let old_blob = commit
            .parent(0)
            .ok()
            .and_then(|parent| parent.tree().ok())
            .and_then(|tree| blob_at_tree(&repo, &tree, &norm))
            .unwrap_or_default();
        (old_blob, new_blob)
    } else if staged {
        (
            head_blob(&repo, &norm).unwrap_or_default(),
            index_blob(&repo, &norm).unwrap_or_default(),
        )
    } else {
        let full = join_rel_path(root, &norm);
        if !is_image {
            if let Ok(meta) = std::fs::metadata(&full) {
                if meta.len() as usize > MAX_DIFF_TEXT_BYTES {
                    return Ok(large_diff(&norm, "M", None, Some(meta.len())));
                }
            }
        }
        (
            index_blob(&repo, &norm).unwrap_or_default(),
            std::fs::read(&full).unwrap_or_default(),
        )
    };

    let status = if old_bytes.is_empty() && !new_bytes.is_empty() {
        "A"
    } else if !old_bytes.is_empty() && new_bytes.is_empty() {
        "D"
    } else {
        "M"
    };

    if is_image {
        let mime = mime_for_rel(&norm);
        let old_url = if old_bytes.is_empty() {
            None
        } else {
            Some(format!("data:{mime};base64,{}", STANDARD.encode(&old_bytes)))
        };
        let new_url = if new_bytes.is_empty() {
            None
        } else {
            Some(format!("data:{mime};base64,{}", STANDARD.encode(&new_bytes)))
        };
        let ext_label = norm
            .rsplit('.')
            .next()
            .unwrap_or("IMG")
            .to_ascii_uppercase();
        return Ok(GitDiffPayload {
            path: norm,
            status: status.to_string(),
            is_image: true,
            is_large: false,
            old_text: String::new(),
            new_text: String::new(),
            old_image_url: old_url,
            new_image_url: new_url,
            old_size: Some(old_bytes.len() as u64),
            new_size: Some(new_bytes.len() as u64),
            old_dimensions: Some(ext_label.clone()),
            new_dimensions: Some(ext_label),
        });
    }

    if old_bytes.len() > MAX_DIFF_TEXT_BYTES
        || new_bytes.len() > MAX_DIFF_TEXT_BYTES
        || has_binary_null(&old_bytes)
        || has_binary_null(&new_bytes)
    {
        return Ok(large_diff(
            &norm,
            status,
            Some(old_bytes.len() as u64),
            Some(new_bytes.len() as u64),
        ));
    }

    Ok(GitDiffPayload {
        path: norm,
        status: status.to_string(),
        is_image: false,
        is_large: false,
        old_text: String::from_utf8_lossy(&old_bytes).to_string(),
        new_text: String::from_utf8_lossy(&new_bytes).to_string(),
        old_image_url: None,
        new_image_url: None,
        old_size: None,
        new_size: None,
        old_dimensions: None,
        new_dimensions: None,
    })
}

// ---------------------------------------------------------------------------
// Remote operations
// ---------------------------------------------------------------------------

use std::sync::OnceLock;

/// Path to `git_identity.json`, injected once at app setup.
///
/// libgit2 invokes the signature fallback from C, where no Tauri `AppHandle` is
/// reachable, so the resolved path is parked in a process-wide cell. Credentials
/// have the same problem and live in `git_credentials` as the single source.
static IDENTITY_PATH: OnceLock<PathBuf> = OnceLock::new();

pub fn configure_identity_path(path: PathBuf) {
    let _ = IDENTITY_PATH.set(path);
}

fn resolve_signature_with_fallback(
    repo: &Repository,
    fallback_path: Option<&Path>,
) -> Result<git2::Signature<'static>, String> {
    if let Ok(sig) = repo.signature() {
        let name = sig.name().unwrap_or("").trim().to_string();
        let email = sig.email().unwrap_or("").trim().to_string();
        if !name.is_empty() && !email.is_empty() {
            return git2::Signature::now(&name, &email)
                .map_err(|e| format!("创建 Git 签名失败: {e}"));
        }
    }
    if let Some(path) = fallback_path {
        if let Ok(Some(identity)) = crate::git_credentials::load_identity_from_path(path) {
            return git2::Signature::now(&identity.name, &identity.email)
                .map_err(|e| format!("创建 Git 签名失败: {e}"));
        }
    }
    Err("缺少 Git 作者配置：请在 Settings → Git 中设置 Name 和 Email".to_string())
}

fn resolve_signature(repo: &Repository) -> Result<git2::Signature<'static>, String> {
    resolve_signature_with_fallback(repo, IDENTITY_PATH.get().map(PathBuf::as_path))
}

fn credential_callbacks() -> git2::RemoteCallbacks<'static> {
    let mut callbacks = git2::RemoteCallbacks::new();
    callbacks.credentials(|url, username_from_url, allowed| {
        if let Some((username, token)) = crate::git_credentials::resolve_credential_for_url(url) {
            return git2::Cred::userpass_plaintext(&username, &token);
        }
        if allowed.contains(git2::CredentialType::SSH_KEY) {
            if let Some(username) = username_from_url {
                return git2::Cred::ssh_key_from_agent(username);
            }
        }
        Err(git2::Error::from_str(
            "没有可用于该远端的凭据，请在 Settings > Git 中配置访问令牌",
        ))
    });
    callbacks
}

#[cfg(target_os = "windows")]
fn normalize_path(path: PathBuf) -> String {
    let raw = path.to_string_lossy().to_string();
    if let Some(rest) = raw.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else if let Some(rest) = raw.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        raw
    }
}

#[cfg(not(target_os = "windows"))]
fn normalize_path(path: PathBuf) -> String {
    path.to_string_lossy().to_string()
}

/// `git clone [--branch <b>] <url> <target>`, returning the absolute path.
pub fn clone(url: &str, target_dir: &str, branch: Option<&str>) -> Result<String, String> {
    clone_with_progress(url, target_dir, branch, None, None)
}

/// `git clone` variant that streams `git:clone-progress` events and honours a
/// cooperative cancel token across sideband, transfer, and checkout phases.
pub fn clone_with_progress(
    url: &str,
    target_dir: &str,
    branch: Option<&str>,
    progress: Option<(
        String,
        std::sync::Arc<dyn Fn(crate::git_clone_progress::GitCloneProgressEvent) + Send + Sync>,
    )>,
    cancel_token: Option<crate::git_clone_progress::CloneCancelToken>,
) -> Result<String, String> {
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    let clean_url = url.trim();
    if clean_url.is_empty() {
        return Err("仓库地址不能为空".to_string());
    }
    let clean_target = target_dir.trim();
    if clean_target.is_empty() {
        return Err("目标目录不能为空".to_string());
    }

    let target = PathBuf::from(clean_target);
    let target_existed_before = target.exists();
    if target_existed_before {
        if target.is_file() {
            return Err(format!("目标路径已存在且为文件: {clean_target}"));
        }
        let mut entries =
            std::fs::read_dir(&target).map_err(|e| format!("无法读取目标目录: {e}"))?;
        if entries.next().is_some() {
            return Err(format!("目标目录非空，无法克隆: {clean_target}"));
        }
    } else if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(|e| format!("创建父目录失败: {e}"))?;
        }
    }

    let cleanup_partial = |path: &Path| {
        if !target_existed_before && path.exists() {
            let _ = std::fs::remove_dir_all(path);
        }
    };

    if cancel_token.as_ref().is_some_and(|t| t.is_cancelled()) {
        return Err("Clone cancelled.".to_string());
    }

    // Clone is the first network call most sessions make: install the platform
    // CA store before libgit2 opens the TLS connection.
    init_tls();

    let mut callbacks = credential_callbacks();
    let throttle_state = Arc::new(Mutex::new((
        Instant::now() - Duration::from_secs(1),
        String::new(),
    )));

    if let Some((ref job_id, ref emit)) = progress {
        let job_sb = job_id.clone();
        let emit_sb = Arc::clone(emit);
        let throttle_sb = Arc::clone(&throttle_state);
        let cancel_sb = cancel_token.clone();
        callbacks.sideband_progress(move |data| {
            if cancel_sb.as_ref().is_some_and(|t| t.is_cancelled()) {
                return false;
            }
            let text = String::from_utf8_lossy(data);
            for raw in text.split(['\r', '\n']) {
                let line = raw.trim();
                if line.is_empty() {
                    continue;
                }
                let ev = crate::git_clone_progress::parse_cli_progress_line(&job_sb, line)
                    .unwrap_or_else(|| {
                        crate::git_clone_progress::make_event(
                            &job_sb,
                            "counting",
                            None,
                            None,
                            None,
                            None,
                            line.to_string(),
                        )
                    });
                let is_done = line.contains("done.") || line.contains("100%");
                let should_emit = throttle_sb
                    .lock()
                    .ok()
                    .map(|mut guard| {
                        let phase_changed = guard.1 != ev.phase;
                        if phase_changed
                            || is_done
                            || guard.0.elapsed() >= Duration::from_millis(80)
                        {
                            guard.0 = Instant::now();
                            guard.1 = ev.phase.clone();
                            true
                        } else {
                            false
                        }
                    })
                    .unwrap_or(true);
                if should_emit {
                    emit_sb(ev);
                }
            }
            true
        });

        let job_tr = job_id.clone();
        let emit_tr = Arc::clone(emit);
        let throttle_tr = Arc::clone(&throttle_state);
        let cancel_tr = cancel_token.clone();
        callbacks.transfer_progress(move |stats| {
            if cancel_tr.as_ref().is_some_and(|t| t.is_cancelled()) {
                return false;
            }
            let total_objs = stats.total_objects() as u64;
            let recv_objs = stats.received_objects() as u64;
            let total_deltas = stats.total_deltas() as u64;
            let idx_deltas = stats.indexed_deltas() as u64;
            let bytes = stats.received_bytes() as u64;

            let (phase, overall, cur, total, message) = if total_objs > 0 && recv_objs < total_objs
            {
                let ratio = (recv_objs as f64 / total_objs as f64).clamp(0.0, 1.0);
                (
                    "receiving",
                    Some(20.0 + ratio * 55.0),
                    Some(recv_objs),
                    Some(total_objs),
                    format!("Receiving objects: {}%", (ratio * 100.0).round() as u64),
                )
            } else if total_deltas > 0 && idx_deltas < total_deltas {
                let ratio = (idx_deltas as f64 / total_deltas as f64).clamp(0.0, 1.0);
                (
                    "resolving",
                    Some(75.0 + ratio * 15.0),
                    Some(idx_deltas),
                    Some(total_deltas),
                    format!("Resolving deltas: {}%", (ratio * 100.0).round() as u64),
                )
            } else if total_objs > 0 {
                (
                    "resolving",
                    Some(90.0),
                    Some(total_objs),
                    Some(total_objs),
                    "Receiving complete".to_string(),
                )
            } else {
                (
                    "connecting",
                    None,
                    None,
                    None,
                    "Connecting to remote…".to_string(),
                )
            };

            let is_complete =
                (total_objs > 0 && recv_objs == total_objs) && (total_deltas == 0 || idx_deltas == total_deltas);
            let should_emit = throttle_tr
                .lock()
                .ok()
                .map(|mut guard| {
                    let phase_changed = guard.1 != phase;
                    if phase_changed
                        || is_complete
                        || guard.0.elapsed() >= Duration::from_millis(80)
                    {
                        guard.0 = Instant::now();
                        guard.1 = phase.to_string();
                        true
                    } else {
                        false
                    }
                })
                .unwrap_or(true);
            if should_emit {
                emit_tr(crate::git_clone_progress::make_event(
                    &job_tr,
                    phase,
                    overall,
                    cur,
                    total,
                    if bytes > 0 { Some(bytes) } else { None },
                    message,
                ));
            }
            true
        });
    } else if let Some(ref cancel_tr) = cancel_token {
        let cancel_sb = cancel_tr.clone();
        callbacks.sideband_progress(move |_| !cancel_sb.is_cancelled());
        let cancel_tp = cancel_tr.clone();
        callbacks.transfer_progress(move |_| !cancel_tp.is_cancelled());
    }

    let mut proxy_opts = git2::ProxyOptions::new();
    proxy_opts.auto();
    let mut fetch_opts = git2::FetchOptions::new();
    fetch_opts.proxy_options(proxy_opts);
    fetch_opts.remote_callbacks(callbacks);

    let mut builder = git2::build::RepoBuilder::new();
    builder.fetch_options(fetch_opts);
    if let Some((ref job_id, ref emit)) = progress {
        let job_co = job_id.clone();
        let emit_co = Arc::clone(emit);
        let throttle_co = Arc::clone(&throttle_state);
        let mut checkout_opts = CheckoutBuilder::new();
        checkout_opts.progress(move |_path, cur, total| {
            let overall = if total > 0 {
                Some(90.0 + ((cur as f64 / total as f64).clamp(0.0, 1.0) * 9.0))
            } else {
                Some(90.0)
            };
            let is_done = total > 0 && cur >= total;
            let should_emit = throttle_co
                .lock()
                .ok()
                .map(|mut guard| {
                    let phase_changed = guard.1 != "checking-out";
                    if phase_changed
                        || is_done
                        || guard.0.elapsed() >= Duration::from_millis(80)
                    {
                        guard.0 = Instant::now();
                        guard.1 = "checking-out".to_string();
                        true
                    } else {
                        false
                    }
                })
                .unwrap_or(true);
            if should_emit {
                emit_co(crate::git_clone_progress::make_event(
                    &job_co,
                    "checking-out",
                    overall,
                    Some(cur as u64),
                    if total > 0 { Some(total as u64) } else { None },
                    None,
                    if total > 0 {
                        format!("Checking out files: {cur}/{total}")
                    } else {
                        "Checking out files…".to_string()
                    },
                ));
            }
        });
        builder.with_checkout(checkout_opts);
    }

    if let Some(name) = branch.map(str::trim).filter(|b| !b.is_empty()) {
        builder.branch(name);
    }

    builder.clone(clean_url, &target).map_err(|e| {
        cleanup_partial(&target);
        if cancel_token.as_ref().is_some_and(|t| t.is_cancelled())
            || e.code() == git2::ErrorCode::User
        {
            return "Clone cancelled.".to_string();
        }
        let raw_err = format!("git clone 失败: {e} [{}]", tls_diagnostics());
        let mut msg = raw_err.clone();
        let lower = raw_err.to_lowercase();
        let is_auth_err = e.code() == git2::ErrorCode::Auth
            || lower.contains("authentication")
            || lower.contains("没有可用于该远端的凭据")
            || lower.contains("401")
            || lower.contains("403")
            || lower.contains("credentials");
        if is_auth_err {
            if let Some(hint) = crate::git_credentials::missing_credential_hint(clean_url) {
                msg.push('\n');
                msg.push_str(&hint);
            }
        } else if let Some(hint) = crate::git_clone_progress::clone_error_hint(&raw_err) {
            msg.push('\n');
            msg.push_str(hint);
        }
        msg
    })?;

    if let Some((ref job_id, ref emit)) = progress {
        emit(crate::git_clone_progress::make_event(
            job_id,
            "done",
            Some(100.0),
            None,
            None,
            None,
            "Done",
        ));
    }

    let resolved = std::fs::canonicalize(&target).unwrap_or(target);
    Ok(normalize_path(resolved))
}

/// Points libgit2 at the platform CA store, once per process.
///
/// Android's system store is a hashed directory (`<subject-hash>.0`), which is
/// exactly what OpenSSL's `SSL_CERT_DIR` expects. Android 14 moved it into the
/// Conscrypt APEX, so both locations are probed in order.
/// CA bundle shipped inside the APK, written to the app's cache dir at startup.
static CA_BUNDLE: OnceLock<PathBuf> = OnceLock::new();

pub fn configure_ca_bundle(path: PathBuf) {
    let _ = CA_BUNDLE.set(path);
}


/// Applies a CA bundle by calling libgit2 directly.
///
/// `git2::opts::set_ssl_cert_file` reported failure on Android while the
/// directory variant succeeded, so the raw entry point is used and its return
/// code kept for diagnostics.
#[allow(dead_code)]
unsafe fn apply_ca_file(path: &Path) -> Result<(), String> {
    match git2::opts::set_ssl_cert_file(path) {
        Ok(()) => Ok(()),
        Err(e) => Err(format!("{} (raw {})", e.message(), e.raw_code())),
    }
}

static TLS_STATE: OnceLock<String> = OnceLock::new();

/// Human-readable description of the TLS trust configuration, appended to
/// network errors so a failure on an unknown device can explain itself.
pub fn tls_diagnostics() -> String {
    TLS_STATE
        .get()
        .cloned()
        .unwrap_or_else(|| "tls: not initialised".to_string())
}

fn init_tls() {
    static TLS_INIT: OnceLock<()> = OnceLock::new();
    TLS_INIT.get_or_init(|| {
        // `state` is only written inside the mobile block below; keep it quiet
        // on desktop where the CA store comes from the OS.
        #[allow(unused_mut, unused_variables)]
        let mut state = String::new();
        #[cfg(any(target_os = "android", target_os = "ios"))]
        unsafe {
            // Prefer the bundled Mozilla store: the app process cannot rely on
            // reading /system/etc/security/cacerts (SELinux denies untrusted_app
            // on several builds), and an empty store turns every handshake into
            // "the SSL certificate is invalid, code=CERTIFICATE (-17)".
            match CA_BUNDLE.get() {
                Some(bundle) => {
                    let exists = bundle.is_file();
                    if exists {
                        // Also export SSL_CERT_FILE so vendored OpenSSL's
                        // SSL_CTX_set_default_verify_paths() always trusts our
                        // bundled Mozilla CA store even if libgit2's
                        // set_ssl_cert_file returns an error on Android.
                        std::env::set_var("SSL_CERT_FILE", bundle);
                    }
                    let rc = if exists {
                        apply_ca_file(bundle)
                    } else {
                        Err("missing".to_string())
                    };
                    state.push_str(&format!(
                        "ca_file={} exists={exists} rc={rc:?}",
                        bundle.display()
                    ));
                    if rc.is_ok() {
                        TLS_STATE.set(state);
                        return;
                    }
                }
                None => state.push_str("ca_file=none "),
            }
            // Fall back to the platform store, preferring Android 14+'s
            // Conscrypt APEX store (which holds up-to-date root CAs) before
            // the legacy /system/etc/security/cacerts directory.
            for dir in [
                "/apex/com.android.conscrypt/cacerts",
                "/system/etc/security/cacerts",
            ] {
                let has_certs = std::fs::read_dir(dir)
                    .map(|entries| {
                        entries
                            .flatten()
                            .any(|entry| entry.file_name().to_string_lossy().ends_with(".0"))
                    })
                    .unwrap_or(false);
                if has_certs && git2::opts::set_ssl_cert_dir(dir).is_ok() {
                    state.push_str(&format!(" ca_dir={dir}"));
                    TLS_STATE.set(state.clone());
                    break;
                }
            }
        }
    });
}

struct PushTarget {
    branch: String,
    remote: String,
    remote_branch: String,
    has_upstream: bool,
    has_remote: bool,
}

/// Mirrors `git rev-parse @{u}` plus the `origin`-first remote fallback.
#[allow(dead_code)]
fn resolve_push_target(repo: &Repository) -> PushTarget {
    let branch = repo
        .head()
        .ok()
        .filter(|head| head.is_branch())
        .and_then(|head| head.shorthand().map(str::to_string))
        .unwrap_or_default();

    if !branch.is_empty() {
        let refname = format!("refs/heads/{branch}");
        if let Ok(upstream) = repo.branch_upstream_name(&refname) {
            if let Some(full) = upstream.as_str() {
                if let Some(rest) = full.strip_prefix("refs/remotes/") {
                    if let Some((remote, remote_branch)) = rest.split_once('/') {
                        return PushTarget {
                            branch,
                            remote: remote.to_string(),
                            remote_branch: remote_branch.to_string(),
                            has_upstream: true,
                            has_remote: true,
                        };
                    }
                }
            }
        }
    }

    let mut remote = String::new();
    if let Ok(remotes) = repo.remotes() {
        let names: Vec<&str> = remotes.iter().flatten().collect();
        if names.contains(&"origin") {
            remote = "origin".to_string();
        } else if let Some(first) = names.first() {
            remote = (*first).to_string();
        }
    }

    let has_remote = !remote.is_empty();
    PushTarget {
        remote_branch: branch.clone(),
        branch,
        remote,
        has_upstream: false,
        has_remote,
    }
}

#[allow(dead_code)]
fn commits_in_range(
    repo: &Repository,
    from: Option<Oid>,
    to: Oid,
    limit: usize,
) -> Result<Vec<CommitEntry>, String> {
    let mut walk = repo.revwalk().map_err(|e| format!("遍历提交失败: {e}"))?;
    walk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME)
        .map_err(|e| format!("设置排序失败: {e}"))?;
    walk.push(to)
        .map_err(|e| format!("无法解析提交 {to}: {e}"))?;
    if let Some(from) = from {
        walk.hide(from).map_err(|e| format!("排除基准失败: {e}"))?;
    }

    let now = now_secs();
    let mut out = Vec::new();
    for oid in walk.take(limit) {
        let oid = oid.map_err(|e| format!("遍历失败: {e}"))?;
        if let Ok(commit) = repo.find_commit(oid) {
            out.push(commit_entry(repo, &commit, now));
        }
    }
    Ok(out)
}

/// Tags whose commits are reachable from `tip`, in `tags()` order.
#[allow(dead_code)]
fn tags_reachable_from(repo: &Repository, tip: Oid) -> Vec<String> {
    let mut out = Vec::new();
    let Ok(names) = repo.tag_names(None) else {
        return out;
    };
    for name in names.iter().flatten() {
        let Ok(obj) = repo.revparse_single(&format!("refs/tags/{name}")) else {
            continue;
        };
        let Ok(commit) = obj.peel_to_commit() else {
            continue;
        };
        if commit.id() == tip || repo.graph_descendant_of(tip, commit.id()).unwrap_or(false) {
            out.push(name.to_string());
        }
    }
    out
}

#[allow(dead_code)]
fn fetch_remote(repo: &Repository, name: &str) -> Result<(), String> {
    let mut remote = repo
        .find_remote(name)
        .map_err(|e| format!("找不到远程仓库 {name}: {e}"))?;
    let mut opts = git2::FetchOptions::new();
    opts.remote_callbacks(credential_callbacks());
    opts.prune(git2::FetchPrune::On);
    remote
        .fetch(&[] as &[&str], Some(&mut opts), None)
        .map_err(|e| format!("拉取 {name} 失败: {e}"))
}

#[allow(dead_code)]
fn push_refspecs(root: &str, refspecs: &[String], force: bool) -> Result<String, String> {
    let repo = open_repo(root)?;
    init_tls();
    let target = resolve_push_target(&repo);
    if !target.has_remote {
        return Err("当前仓库尚未配置远程仓库 (remote)".to_string());
    }

    let mut remote = repo
        .find_remote(&target.remote)
        .map_err(|e| format!("找不到远程仓库 {}: {e}", target.remote))?;

    // libgit2 has no `--force-with-lease`: a leading `+` is the closest
    // equivalent. The UI only offers it behind an explicit confirmation.
    let spec: Vec<String> = refspecs
        .iter()
        .map(|r| {
            if force && !r.starts_with('+') {
                format!("+{r}")
            } else {
                r.clone()
            }
        })
        .collect();
    let refs: Vec<&str> = spec.iter().map(String::as_str).collect();

    let mut opts = git2::PushOptions::new();
    opts.remote_callbacks(credential_callbacks());
    remote
        .push(&refs, Some(&mut opts))
        .map_err(|e| format!("推送到 {} 失败: {e}", target.remote))?;

    Ok(format!(
        "已推送 {} 个引用到 {}",
        refs.len(),
        target.remote
    ))
}

#[allow(dead_code)]
fn push_current_branch(root: &str, force: bool) -> Result<String, String> {
    let repo = open_repo(root)?;
    let target = resolve_push_target(&repo);
    if target.branch.is_empty() {
        return Err("当前处于游离 HEAD 状态，无法直接推送分支".to_string());
    }
    if !target.has_remote {
        return Err("当前仓库尚未配置远程仓库 (remote)".to_string());
    }

    let refspec = format!(
        "refs/heads/{}:refs/heads/{}",
        target.branch, target.remote_branch
    );
    let message = push_refspecs(root, &[refspec], force)?;

    if !target.has_upstream {
        if let Ok(mut cfg) = repo.config() {
            let _ = cfg.set_str(
                &format!("branch.{}.remote", target.branch),
                &target.remote,
            );
            let _ = cfg.set_str(
                &format!("branch.{}.merge", target.branch),
                &format!("refs/heads/{}", target.remote_branch),
            );
        }
    }

    Ok(message)
}

/// `git pull`: fetch, then fast-forward or create a merge commit.
#[allow(dead_code)]
fn pull_current_branch(root: &str) -> Result<String, String> {
    let repo = open_repo(root)?;
    let head = repo.head().map_err(|e| format!("无法读取 HEAD: {e}"))?;
    if !head.is_branch() {
        return Err("当前处于游离 HEAD 状态，无法 pull".to_string());
    }
    let branch = head.shorthand().unwrap_or_default().to_string();
    drop(head);

    let target = resolve_push_target(&repo);
    if !target.has_remote {
        return Err("当前仓库尚未配置远程仓库 (remote)".to_string());
    }
    init_tls();
    fetch_remote(&repo, &target.remote)?;

    let fetch_commit = {
        let fetch_head = repo
            .find_reference("FETCH_HEAD")
            .map_err(|e| format!("读取 FETCH_HEAD 失败: {e}"))?;
        repo.reference_to_annotated_commit(&fetch_head)
            .map_err(|e| format!("解析 FETCH_HEAD 失败: {e}"))?
    };

    let (analysis, _) = repo
        .merge_analysis(&[&fetch_commit])
        .map_err(|e| format!("合并分析失败: {e}"))?;

    if analysis.is_up_to_date() {
        return Ok("Already up to date.".to_string());
    }

    if analysis.is_fast_forward() {
        let oid = fetch_commit.id();
        let object = repo
            .find_object(oid, None)
            .map_err(|e| format!("读取远端提交对象失败: {e}"))?;
        repo.checkout_tree(&object, Some(CheckoutBuilder::new().safe()))
            .map_err(|e| format!("更新工作区失败: {e}"))?;
        {
            let mut reference = repo
                .find_reference(&format!("refs/heads/{branch}"))
                .map_err(|e| format!("找不到分支 {branch}: {e}"))?;
            reference
                .set_target(oid, "pull: fast-forward")
                .map_err(|e| format!("更新分支失败: {e}"))?;
        }
        repo.set_head(&format!("refs/heads/{branch}"))
            .map_err(|e| format!("切换 HEAD 失败: {e}"))?;
        return Ok(format!("Fast-forward 到 {}", &oid.to_string()[..7]));
    }

    if analysis.is_normal() {
        let mut checkout = CheckoutBuilder::new();
        checkout.safe();
        let mut merge_opts = git2::MergeOptions::new();
        repo.merge(
            &[&fetch_commit],
            Some(&mut merge_opts),
            Some(&mut checkout),
        )
        .map_err(|e| format!("合并失败: {e}"))?;

        let mut index = repo.index().map_err(|e| format!("读取索引失败: {e}"))?;
        if index.has_conflicts() {
            let _ = repo.checkout_head(Some(&mut CheckoutBuilder::new().force()));
            let _ = repo.cleanup_state();
            return Err("Pull 合并存在冲突，请使用 Merge 手动合并并解决冲突".to_string());
        }
        let tree_oid = index
            .write_tree()
            .map_err(|e| format!("写入索引树失败: {e}"))?;
        let tree = repo.find_tree(tree_oid).map_err(|e| e.to_string())?;
        let head_commit = repo
            .head()
            .and_then(|h| h.peel_to_commit())
            .map_err(|e| format!("读取 HEAD 提交失败: {e}"))?;
        let incoming = repo
            .find_commit(fetch_commit.id())
            .map_err(|e| format!("读取远端提交失败: {e}"))?;
        let sig = resolve_signature(&repo)?;
        let message = format!(
            "Merge branch '{}' of {}",
            target.remote_branch, target.remote
        );
        repo.commit(
            Some("HEAD"),
            &sig,
            &sig,
            &message,
            &tree,
            &[&head_commit, &incoming],
        )
        .map_err(|e| format!("创建合并提交失败: {e}"))?;
        let _ = repo.cleanup_state();
        repo.checkout_head(Some(&mut CheckoutBuilder::new().safe()))
            .map_err(|e| format!("更新工作区失败: {e}"))?;
        return Ok(format!("合并完成: {message}"));
    }

    Err("无法自动合并：请先提交或还原本地修改".to_string())
}

#[allow(dead_code)]
fn push_preview(root: &str) -> Result<GitPushPreview, String> {
    let repo = open_repo(root)?;
    let target = resolve_push_target(&repo);
    let head_oid = repo
        .head()
        .ok()
        .filter(|h| h.is_branch())
        .and_then(|h| h.target());

    let mut commits = Vec::new();
    if let Some(head) = head_oid {
        let upstream_ref = if target.has_upstream {
            Some(format!(
                "refs/remotes/{}/{}",
                target.remote, target.remote_branch
            ))
        } else if target.has_remote && !target.branch.is_empty() {
            Some(format!(
                "refs/remotes/{}/{}",
                target.remote, target.branch
            ))
        } else {
            None
        };

        let base = upstream_ref
            .and_then(|name| repo.revparse_single(&name).ok())
            .and_then(|obj| obj.peel_to_commit().ok())
            .map(|commit| commit.id());

        commits = commits_in_range(&repo, base, head, 200).unwrap_or_default();
    }

    let display_branch = if target.branch.is_empty() {
        "HEAD".to_string()
    } else {
        target.branch.clone()
    };

    Ok(GitPushPreview {
        branch: display_branch,
        remote: target.remote,
        remote_branch: target.remote_branch,
        has_upstream: target.has_upstream,
        has_remote: target.has_remote,
        commits,
        all_tags: tags(root).unwrap_or_default(),
        current_branch_tags: head_oid
            .map(|oid| tags_reachable_from(&repo, oid))
            .unwrap_or_default(),
    })
}

/// Sanity check that libgit2 is linked and can create a repository.
pub fn engine_probe() -> Result<String, String> {
    let dir = std::env::temp_dir().join(format!(
        "houxue-libgit2-probe-{}-{}",
        std::process::id(),
        uuid::Uuid::new_v4()
    ));
    let _ = std::fs::remove_dir_all(&dir);

    let repo = Repository::init(&dir).map_err(|e| format!("libgit2 init failed: {e}"))?;
    let gitdir = repo.path().to_string_lossy().to_string();
    drop(repo);
    let _ = std::fs::remove_dir_all(&dir);
    Ok(gitdir)
}

/// True when `path` is inside a Git work tree.
pub fn is_repository(path: &std::path::Path) -> bool {
    Repository::discover(path).is_ok()
}

// ---------------------------------------------------------------------------
// Tauri command wrappers
//
// Same command names and argument shapes as `crate::git`, so `lib.rs` can alias
// one module or the other at compile time. Mobile targets have no `git` binary,
// so they must use these.
// ---------------------------------------------------------------------------

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_init(root: String) -> Result<(), String> {
    init(&root)
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_status(root: String) -> Result<GitStatusPayload, String> {
    status(&root)
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_diff_content(
    root: String,
    rel_path: String,
    staged: bool,
    commit_hash: Option<String>,
) -> Result<GitDiffPayload, String> {
    diff_content(&root, &rel_path, staged, commit_hash.as_deref())
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_stage(root: String, paths: Vec<String>) -> Result<(), String> {
    stage(&root, &paths)
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_unstage(root: String, paths: Vec<String>) -> Result<(), String> {
    unstage(&root, &paths)
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_rollback(
    root: String,
    paths: Vec<String>,
    untracked_paths: Vec<String>,
) -> Result<(), String> {
    rollback(&root, &paths, &untracked_paths)
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_commit(root: String, message: String, amend: bool) -> Result<String, String> {
    commit(&root, &message, amend)
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_last_commit_message(root: String) -> Result<String, String> {
    Ok(last_commit_message(&root))
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_log(
    root: String,
    skip: usize,
    limit: usize,
    filter: Option<String>,
    branch: Option<String>,
) -> Result<Vec<CommitEntry>, String> {
    log(&root, skip, limit, filter.as_deref(), branch.as_deref())
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_commit_files(
    root: String,
    hash: String,
) -> Result<Vec<CommitFileEntry>, String> {
    commit_files(&root, &hash)
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_commit_branches(root: String, hash: String) -> Result<Vec<String>, String> {
    commit_branches(&root, &hash)
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_branches(root: String) -> Result<Vec<BranchInfo>, String> {
    branches(&root)
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_tags(root: String) -> Result<Vec<String>, String> {
    tags(&root)
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_checkout(root: String, branch: String) -> Result<(), String> {
    checkout(&root, &branch)
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_create_branch(
    root: String,
    name: String,
    start_point: Option<String>,
    checkout: Option<bool>,
) -> Result<(), String> {
    create_branch(&root, &name, start_point.as_deref(), checkout.unwrap_or(true))
}

fn push_delete_ref(repo: &Repository, remote_name: &str, remote_ref: &str) -> Result<(), String> {
    init_tls();
    let mut rem = repo
        .find_remote(remote_name)
        .map_err(|e| format!("找不到远程仓库 '{remote_name}': {e}"))?;
    let mut opts = git2::PushOptions::new();
    opts.remote_callbacks(credential_callbacks());
    let refspec = format!(":{remote_ref}");
    rem.push(&[refspec.as_str()], Some(&mut opts))
        .map_err(|e| format!("删除远端引用 '{remote_ref}' 失败: {e}"))?;
    Ok(())
}

fn resolve_annotated_commit<'repo>(
    repo: &'repo Repository,
    spec: &str,
) -> Result<git2::AnnotatedCommit<'repo>, String> {
    for candidate in [
        format!("refs/heads/{spec}"),
        format!("refs/remotes/{spec}"),
        format!("refs/tags/{spec}"),
    ] {
        if let Ok(reference) = repo.find_reference(&candidate) {
            if let Ok(annotated) = repo.reference_to_annotated_commit(&reference) {
                return Ok(annotated);
            }
        }
    }
    let obj = repo
        .revparse_single(spec)
        .map_err(|e| format!("无法解析引用 '{spec}': {e}"))?;
    let commit = obj
        .peel_to_commit()
        .map_err(|e| format!("目标 '{spec}' 不是有效的提交: {e}"))?;
    repo.find_annotated_commit(commit.id())
        .map_err(|e| format!("构建提交引用 '{spec}' 失败: {e}"))
}

pub fn delete_branch(
    root: &str,
    name: &str,
    remote: bool,
    force: bool,
    delete_remote: bool,
) -> Result<(), String> {
    let clean = name.trim();
    if clean.is_empty() || clean.starts_with('-') || clean.chars().any(char::is_whitespace) {
        return Err("无效的分支名称".to_string());
    }
    let repo = open_repo(root)?;

    if remote {
        let Some((remote_name, remote_branch)) = clean.split_once('/') else {
            return Err("无效的远程分支名称".to_string());
        };
        if remote_name.is_empty() || remote_branch.is_empty() {
            return Err("无效的远程分支名称".to_string());
        }
        push_delete_ref(&repo, remote_name, &format!("refs/heads/{remote_branch}"))?;
        if let Ok(mut tracking) =
            repo.find_reference(&format!("refs/remotes/{remote_name}/{remote_branch}"))
        {
            let _ = tracking.delete();
        }
        return Ok(());
    }

    let mut b = repo
        .find_branch(clean, BranchType::Local)
        .map_err(|e| format!("查找本地分支 '{clean}' 失败: {e}"))?;
    if b.is_head() {
        return Err(format!("无法删除当前检出的分支 '{clean}'"));
    }

    let branch_oid = b.get().target();
    let upstream_info: Option<(String, String, Option<Oid>)> = b
        .upstream()
        .ok()
        .and_then(|up| {
            let up_oid = up.get().target();
            let up_name = up.name().ok().flatten()?.to_string();
            let (r, rb) = up_name.split_once('/')?;
            Some((r.to_string(), rb.to_string(), up_oid))
        });

    if !force {
        if let Some(boid) = branch_oid {
            let merged_into_head = repo
                .head()
                .ok()
                .and_then(|h| h.target())
                .map(|hoid| hoid == boid || repo.graph_descendant_of(hoid, boid).unwrap_or(false))
                .unwrap_or(false);
            let merged_into_upstream = upstream_info
                .as_ref()
                .and_then(|(_, _, uoid)| *uoid)
                .map(|uoid| uoid == boid || repo.graph_descendant_of(uoid, boid).unwrap_or(false))
                .unwrap_or(false);
            if !merged_into_head && !merged_into_upstream {
                return Err(format!(
                    "分支 '{clean}' 尚未完全合并，请勾选强制删除后重试"
                ));
            }
        }
    }

    b.delete()
        .map_err(|e| format!("删除分支 '{clean}' 失败: {e}"))?;

    if delete_remote {
        let (remote_name, remote_branch) = if let Some((r, rb, _)) = upstream_info {
            (r, rb)
        } else {
            let target = resolve_push_target(&repo);
            let r = if target.has_remote {
                target.remote
            } else {
                "origin".to_string()
            };
            (r, clean.to_string())
        };
        push_delete_ref(&repo, &remote_name, &format!("refs/heads/{remote_branch}"))?;
        if let Ok(mut tracking) =
            repo.find_reference(&format!("refs/remotes/{remote_name}/{remote_branch}"))
        {
            let _ = tracking.delete();
        }
    }

    Ok(())
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_delete_branch(
    root: String,
    name: String,
    remote: bool,
    force: bool,
    delete_remote: bool,
) -> Result<(), String> {
    tokio::task::spawn_blocking(move || delete_branch(&root, &name, remote, force, delete_remote))
        .await
        .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

pub fn merge_branch(
    root: &str,
    source: &str,
    no_ff: bool,
    squash: bool,
    no_commit: bool,
    ff_only: bool,
) -> Result<GitOpOutcome, String> {
    let clean_source = source.trim();
    if clean_source.is_empty() || clean_source.starts_with('-') {
        return Err("无效的合并源分支".to_string());
    }
    let repo = open_repo(root)?;
    let annotated = resolve_annotated_commit(&repo, clean_source)?;
    let (analysis, _) = repo
        .merge_analysis(&[&annotated])
        .map_err(|e| format!("合并分析失败: {e}"))?;

    if analysis.is_up_to_date() {
        return Ok(GitOpOutcome {
            status: "ok".to_string(),
            message: "Already up to date.".to_string(),
            conflicts: Vec::new(),
        });
    }

    if analysis.is_fast_forward() && !no_ff && !squash && !no_commit {
        let oid = annotated.id();
        let object = repo
            .find_object(oid, None)
            .map_err(|e| format!("读取目标提交失败: {e}"))?;
        repo.checkout_tree(&object, Some(CheckoutBuilder::new().safe()))
            .map_err(|e| format!("快进更新工作区失败: {e}"))?;
        let head = repo.head().map_err(|e| format!("读取 HEAD 失败: {e}"))?;
        if head.is_branch() {
            let ref_name = head
                .name()
                .ok_or_else(|| "无法解析当前分支引用".to_string())?
                .to_string();
            drop(head);
            let mut reference = repo
                .find_reference(&ref_name)
                .map_err(|e| format!("找不到当前分支引用: {e}"))?;
            reference
                .set_target(oid, &format!("merge {clean_source}: Fast-forward"))
                .map_err(|e| format!("快进更新分支失败: {e}"))?;
            repo.set_head(&ref_name)
                .map_err(|e| format!("更新 HEAD 失败: {e}"))?;
        } else {
            drop(head);
            repo.set_head_detached(oid)
                .map_err(|e| format!("更新游离 HEAD 失败: {e}"))?;
        }
        return Ok(GitOpOutcome {
            status: "ok".to_string(),
            message: format!("Fast-forward to {}", &oid.to_string()[..7]),
            conflicts: Vec::new(),
        });
    }

    if ff_only {
        return Err("无法快进合并（--ff-only），当前分支与目标分支已分叉".to_string());
    }

    let mut merge_opts = git2::MergeOptions::new();
    let mut checkout_opts = CheckoutBuilder::new();
    checkout_opts
        .safe()
        .allow_conflicts(true)
        .conflict_style_merge(true);
    repo.merge(&[&annotated], Some(&mut merge_opts), Some(&mut checkout_opts))
        .map_err(|e| format!("Merge 失败: {e}"))?;

    let default_msg = format!("Merge branch '{clean_source}'");
    let _ = std::fs::write(repo.path().join("MERGE_MSG"), format!("{default_msg}\n"));

    let mut index = repo
        .index()
        .map_err(|e| format!("读取 Git 索引失败: {e}"))?;
    if index.has_conflicts() {
        return Ok(GitOpOutcome {
            status: "conflict".to_string(),
            message: format!("合并 '{clean_source}' 存在冲突，请解决后继续"),
            conflicts: collect_index_conflicts(&index),
        });
    }

    if squash {
        let _ = repo.cleanup_state();
        return Ok(GitOpOutcome {
            status: "ok".to_string(),
            message: format!("Squash merge '{clean_source}' staged"),
            conflicts: Vec::new(),
        });
    }

    if no_commit {
        return Ok(GitOpOutcome {
            status: "ok".to_string(),
            message: format!("Merge '{clean_source}' staged (not committed)"),
            conflicts: Vec::new(),
        });
    }

    let tree_oid = index
        .write_tree()
        .map_err(|e| format!("写入合并树对象失败: {e}"))?;
    let tree = repo
        .find_tree(tree_oid)
        .map_err(|e| format!("查找合并树对象失败: {e}"))?;
    let head_commit = repo
        .head()
        .and_then(|h| h.peel_to_commit())
        .map_err(|e| format!("读取 HEAD 提交失败: {e}"))?;
    let incoming_commit = repo
        .find_commit(annotated.id())
        .map_err(|e| format!("读取合并源提交失败: {e}"))?;
    let sig = resolve_signature(&repo)?;
    let oid = repo
        .commit(
            Some("HEAD"),
            &sig,
            &sig,
            &default_msg,
            &tree,
            &[&head_commit, &incoming_commit],
        )
        .map_err(|e| format!("创建合并提交失败: {e}"))?;
    let _ = repo.cleanup_state();

    Ok(GitOpOutcome {
        status: "ok".to_string(),
        message: format!("[{}] {default_msg}", &oid.to_string()[..7]),
        conflicts: Vec::new(),
    })
}

pub fn merge_action(root: &str, action: &str) -> Result<GitOpOutcome, String> {
    let repo = open_repo(root)?;
    match action {
        "abort" => abort_sequencer_op(&repo, "Merge"),
        "continue" => {
            let mut index = repo
                .index()
                .map_err(|e| format!("读取 Git 索引失败: {e}"))?;
            if index.has_conflicts() {
                return Ok(GitOpOutcome {
                    status: "conflict".to_string(),
                    message: "仍存在未解决的冲突，请解决后继续".to_string(),
                    conflicts: collect_index_conflicts(&index),
                });
            }
            let head_commit = repo
                .head()
                .and_then(|h| h.peel_to_commit())
                .map_err(|e| format!("读取 HEAD 提交失败: {e}"))?;
            let mut parents: Vec<git2::Commit<'_>> = vec![head_commit];
            let merge_head_path = repo.path().join("MERGE_HEAD");
            if let Ok(content) = std::fs::read_to_string(&merge_head_path) {
                for line in content.lines() {
                    let hex = line.trim();
                    if let Ok(oid) = Oid::from_str(hex) {
                        if let Ok(c) = repo.find_commit(oid) {
                            parents.push(c);
                        }
                    }
                }
            }
            let parent_refs: Vec<&git2::Commit<'_>> = parents.iter().collect();
            let tree_oid = index
                .write_tree()
                .map_err(|e| format!("写入树对象失败: {e}"))?;
            let tree = repo
                .find_tree(tree_oid)
                .map_err(|e| format!("查找树对象失败: {e}"))?;
            let sig = resolve_signature(&repo)?;
            let msg = std::fs::read_to_string(repo.path().join("MERGE_MSG"))
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Merge commit".to_string());
            let oid = repo
                .commit(Some("HEAD"), &sig, &sig, &msg, &tree, &parent_refs)
                .map_err(|e| format!("创建合并提交失败: {e}"))?;
            let _ = repo.cleanup_state();
            Ok(GitOpOutcome {
                status: "ok".to_string(),
                message: format!("[{}] {msg}", &oid.to_string()[..7]),
                conflicts: Vec::new(),
            })
        }
        other => Err(format!("不支持的 Merge 操作: {other}")),
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_merge(
    root: String,
    source: String,
    no_ff: Option<bool>,
    squash: Option<bool>,
    no_commit: Option<bool>,
    ff_only: Option<bool>,
) -> Result<GitOpOutcome, String> {
    tokio::task::spawn_blocking(move || {
        merge_branch(
            &root,
            &source,
            no_ff.unwrap_or(false),
            squash.unwrap_or(false),
            no_commit.unwrap_or(false),
            ff_only.unwrap_or(false),
        )
    })
    .await
    .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_merge_action(root: String, action: String) -> Result<GitOpOutcome, String> {
    tokio::task::spawn_blocking(move || merge_action(&root, &action))
        .await
        .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

fn rebase_autostash_marker(repo: &Repository) -> PathBuf {
    repo.path().join("HOUXUE_REBASE_AUTOSTASH")
}

fn restore_rebase_autostash_if_marked(root: &str, repo: &Repository) {
    let marker = rebase_autostash_marker(repo);
    if marker.exists() {
        let _ = std::fs::remove_file(&marker);
        let _ = stash_apply(root, 0, true);
    }
}

fn drive_rebase(
    repo: &Repository,
    rebase: &mut git2::Rebase<'_>,
    sig: &git2::Signature<'_>,
) -> Result<GitOpOutcome, String> {
    while let Some(op_res) = rebase.next() {
        op_res.map_err(|e| format!("Rebase 应用提交失败: {e}"))?;
        let index = repo
            .index()
            .map_err(|e| format!("读取 Git 索引失败: {e}"))?;
        if index.has_conflicts() {
            return Ok(GitOpOutcome {
                status: "conflict".to_string(),
                message: "Rebase 存在冲突，请解决后继续或跳过".to_string(),
                conflicts: collect_index_conflicts(&index),
            });
        }
        match rebase.commit(None, sig, None) {
            Ok(_) => {}
            Err(e) if e.code() == git2::ErrorCode::Applied => {}
            Err(e) => return Err(format!("Rebase 提交失败: {e}")),
        }
    }
    rebase
        .finish(Some(sig))
        .map_err(|e| format!("完成 Rebase 失败: {e}"))?;
    Ok(GitOpOutcome {
        status: "ok".to_string(),
        message: "Rebase completed".to_string(),
        conflicts: Vec::new(),
    })
}

pub fn rebase_onto(root: &str, onto: &str, autostash: bool) -> Result<GitOpOutcome, String> {
    let clean_onto = onto.trim();
    if clean_onto.is_empty() || clean_onto.starts_with('-') {
        return Err("无效的 Rebase 目标分支".to_string());
    }

    if autostash {
        let st = status(root)?;
        if !st.staged.is_empty() || st.unstaged.iter().any(|e| !e.untracked) {
            if stash_push(root, Some("houxue-rebase-autostash"), false).is_ok() {
                let repo_tmp = open_repo(root)?;
                let _ = std::fs::write(rebase_autostash_marker(&repo_tmp), "1");
            }
        }
    }

    let repo = open_repo(root)?;
    let upstream = resolve_annotated_commit(&repo, clean_onto)?;
    let sig = resolve_signature(&repo)?;
    let mut opts = git2::RebaseOptions::new();
    opts.inmemory(false);
    let mut checkout = CheckoutBuilder::new();
    checkout
        .safe()
        .allow_conflicts(true)
        .conflict_style_merge(true);
    opts.checkout_options(checkout);

    let mut rebase = repo
        .rebase(None, Some(&upstream), None, Some(&mut opts))
        .map_err(|e| {
            restore_rebase_autostash_if_marked(root, &repo);
            format!("启动 Rebase 失败: {e}")
        })?;

    let outcome = drive_rebase(&repo, &mut rebase, &sig)?;
    if outcome.status == "ok" {
        drop(rebase);
        restore_rebase_autostash_if_marked(root, &repo);
    }
    Ok(outcome)
}

pub fn rebase_action(root: &str, action: &str) -> Result<GitOpOutcome, String> {
    let repo = open_repo(root)?;
    match action {
        "abort" => {
            let mut rebase = repo
                .open_rebase(None)
                .map_err(|e| format!("当前没有进行中的 Rebase: {e}"))?;
            rebase
                .abort()
                .map_err(|e| format!("中止 Rebase 失败: {e}"))?;
            drop(rebase);
            restore_rebase_autostash_if_marked(root, &repo);
            Ok(GitOpOutcome {
                status: "ok".to_string(),
                message: "已中止 Rebase".to_string(),
                conflicts: Vec::new(),
            })
        }
        "continue" => {
            let index = repo
                .index()
                .map_err(|e| format!("读取 Git 索引失败: {e}"))?;
            if index.has_conflicts() {
                return Ok(GitOpOutcome {
                    status: "conflict".to_string(),
                    message: "仍存在未解决的冲突，请解决后继续".to_string(),
                    conflicts: collect_index_conflicts(&index),
                });
            }
            drop(index);
            let sig = resolve_signature(&repo)?;
            let mut rebase = repo
                .open_rebase(None)
                .map_err(|e| format!("当前没有进行中的 Rebase: {e}"))?;
            match rebase.commit(None, &sig, None) {
                Ok(_) => {}
                Err(e) if e.code() == git2::ErrorCode::Applied => {}
                Err(e) => return Err(format!("Rebase 提交当前步骤失败: {e}")),
            }
            let outcome = drive_rebase(&repo, &mut rebase, &sig)?;
            if outcome.status == "ok" {
                drop(rebase);
                restore_rebase_autostash_if_marked(root, &repo);
            }
            Ok(outcome)
        }
        "skip" => {
            let sig = resolve_signature(&repo)?;
            let mut cb = CheckoutBuilder::new();
            cb.force();
            repo.checkout_head(Some(&mut cb))
                .map_err(|e| format!("跳过前重置工作区失败: {e}"))?;
            let mut rebase = repo
                .open_rebase(None)
                .map_err(|e| format!("当前没有进行中的 Rebase: {e}"))?;
            let outcome = drive_rebase(&repo, &mut rebase, &sig)?;
            if outcome.status == "ok" {
                drop(rebase);
                restore_rebase_autostash_if_marked(root, &repo);
            }
            Ok(outcome)
        }
        other => Err(format!("不支持的 Rebase 操作: {other}")),
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_rebase(
    root: String,
    onto: String,
    autostash: Option<bool>,
) -> Result<GitOpOutcome, String> {
    tokio::task::spawn_blocking(move || rebase_onto(&root, &onto, autostash.unwrap_or(false)))
        .await
        .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_rebase_action(root: String, action: String) -> Result<GitOpOutcome, String> {
    tokio::task::spawn_blocking(move || rebase_action(&root, &action))
        .await
        .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

pub fn resolve_conflict(root: &str, path: &str, strategy: &str) -> Result<(), String> {
    let norm = path.trim().replace('\\', "/");
    if norm.is_empty()
        || norm.starts_with('/')
        || norm.contains("..")
        || norm.contains(':')
    {
        return Err("无效的文件路径".to_string());
    }
    if strategy != "ours" && strategy != "theirs" {
        return Err(format!("不支持的冲突解决策略: {strategy}"));
    }

    let repo = open_repo(root)?;
    let workdir = repo
        .workdir()
        .ok_or_else(|| "裸仓库不支持冲突解决".to_string())?
        .to_path_buf();
    let mut index = repo
        .index()
        .map_err(|e| format!("读取 Git 索引失败: {e}"))?;

    let mut matched = false;
    let mut chosen_oid: Option<Oid> = None;
    {
        let conflicts = index
            .conflicts()
            .map_err(|e| format!("读取冲突列表失败: {e}"))?;
        for entry_res in conflicts {
            let entry = entry_res.map_err(|e| format!("遍历冲突条目失败: {e}"))?;
            let entry_path = entry
                .our
                .as_ref()
                .or(entry.their.as_ref())
                .or(entry.ancestor.as_ref())
                .map(|item| String::from_utf8_lossy(&item.path).replace('\\', "/"));
            if entry_path.as_deref() == Some(norm.as_str()) {
                matched = true;
                let picked = if strategy == "ours" {
                    entry.our
                } else {
                    entry.their
                };
                chosen_oid = picked.map(|item| item.id);
                break;
            }
        }
    }

    if !matched {
        return Err(format!("未找到冲突文件: {norm}"));
    }

    let rel = Path::new(&norm);
    index
        .conflict_remove(rel)
        .map_err(|e| format!("移除冲突标记失败: {e}"))?;

    let abs_path = workdir.join(rel);
    if let Some(oid) = chosen_oid {
        let blob = repo
            .find_blob(oid)
            .map_err(|e| format!("读取冲突版本内容失败: {e}"))?;
        if let Some(parent) = abs_path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        std::fs::write(&abs_path, blob.content())
            .map_err(|e| format!("写入解决后的文件失败: {e}"))?;
        index
            .add_path(rel)
            .map_err(|e| format!("暂存已解决文件失败: {e}"))?;
    } else {
        if abs_path.exists() {
            let _ = std::fs::remove_file(&abs_path);
        }
        let _ = index.remove_path(rel);
    }

    index
        .write()
        .map_err(|e| format!("写入 Git 索引失败: {e}"))?;
    Ok(())
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_resolve_conflict(
    root: String,
    path: String,
    strategy: String,
) -> Result<(), String> {
    tokio::task::spawn_blocking(move || resolve_conflict(&root, &path, &strategy))
        .await
        .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

fn collect_index_conflicts(index: &git2::Index) -> Vec<String> {
    let mut out = Vec::new();
    let Ok(conflicts) = index.conflicts() else {
        return out;
    };
    for conflict in conflicts.flatten() {
        let entry = conflict.our.or(conflict.their).or(conflict.ancestor);
        if let Some(item) = entry {
            let path = String::from_utf8_lossy(&item.path).replace('\\', "/");
            if !path.is_empty() && !out.contains(&path) {
                out.push(path);
            }
        }
    }
    out
}

fn finish_sequencer_commit(repo: &Repository, default_msg: &str) -> Result<GitOpOutcome, String> {
    let mut index = repo
        .index()
        .map_err(|e| format!("读取 Git 索引失败: {e}"))?;
    if index.has_conflicts() {
        return Ok(GitOpOutcome {
            status: "conflict".to_string(),
            message: "存在未解决的冲突，请解决后继续".to_string(),
            conflicts: collect_index_conflicts(&index),
        });
    }
    let tree_id = index
        .write_tree()
        .map_err(|e| format!("写入树对象失败: {e}"))?;
    let tree = repo
        .find_tree(tree_id)
        .map_err(|e| format!("查找树对象失败: {e}"))?;
    let sig = resolve_signature(repo)?;
    let head = repo
        .head()
        .and_then(|r| r.peel_to_commit())
        .map_err(|e| format!("读取 HEAD 提交失败: {e}"))?;
    let merge_msg_path = repo.path().join("MERGE_MSG");
    let msg = std::fs::read_to_string(&merge_msg_path)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| default_msg.to_string());
    let oid = repo
        .commit(Some("HEAD"), &sig, &sig, &msg, &tree, &[&head])
        .map_err(|e| format!("创建提交失败: {e}"))?;
    let _ = repo.cleanup_state();
    Ok(GitOpOutcome {
        status: "ok".to_string(),
        message: format!("[{oid}] {msg}"),
        conflicts: Vec::new(),
    })
}

fn abort_sequencer_op(repo: &Repository, label: &str) -> Result<GitOpOutcome, String> {
    let mut cb = CheckoutBuilder::new();
    cb.force();
    repo.checkout_head(Some(&mut cb))
        .map_err(|e| format!("恢复工作区失败: {e}"))?;
    repo.cleanup_state()
        .map_err(|e| format!("清理 {label} 状态失败: {e}"))?;
    Ok(GitOpOutcome {
        status: "ok".to_string(),
        message: format!("已中止 {label}"),
        conflicts: Vec::new(),
    })
}

pub fn reset_branch(root: &str, target: &str, mode: &str) -> Result<(), String> {
    let clean_target = target.trim();
    if clean_target.is_empty()
        || clean_target.starts_with('-')
        || clean_target.chars().any(char::is_whitespace)
    {
        return Err("无效的 Reset 目标".to_string());
    }
    let reset_type = match mode {
        "soft" => ResetType::Soft,
        "mixed" => ResetType::Mixed,
        "hard" => ResetType::Hard,
        other => return Err(format!("不支持的 Reset 模式: {other}")),
    };
    let repo = open_repo(root)?;
    let obj = repo
        .revparse_single(clean_target)
        .map_err(|e| format!("无法解析目标 '{clean_target}': {e}"))?;
    let mut cb = CheckoutBuilder::new();
    repo.reset(
        &obj,
        reset_type,
        if matches!(reset_type, ResetType::Hard) {
            Some(&mut cb)
        } else {
            None
        },
    )
    .map_err(|e| format!("Reset 失败: {e}"))?;
    Ok(())
}

pub fn cherry_pick(root: &str, hash: &str) -> Result<GitOpOutcome, String> {
    let clean_hash = hash.trim();
    if clean_hash.is_empty()
        || clean_hash.starts_with('-')
        || clean_hash.chars().any(char::is_whitespace)
    {
        return Err("无效的提交哈希".to_string());
    }
    let repo = open_repo(root)?;
    let commit = repo
        .revparse_single(clean_hash)
        .and_then(|o| o.peel_to_commit())
        .map_err(|e| format!("无法查找提交 '{clean_hash}': {e}"))?;
    let mut opts = git2::CherrypickOptions::new();
    if commit.parent_count() > 1 {
        opts.mainline(1);
    }
    repo.cherrypick(&commit, Some(&mut opts))
        .map_err(|e| format!("Cherry-Pick 失败: {e}"))?;
    let fallback = commit.message().unwrap_or("Cherry-pick").trim().to_string();
    finish_sequencer_commit(&repo, &fallback)
}

pub fn cherry_pick_action(root: &str, action: &str) -> Result<GitOpOutcome, String> {
    let repo = open_repo(root)?;
    match action {
        "continue" => finish_sequencer_commit(&repo, "Cherry-pick"),
        "abort" => abort_sequencer_op(&repo, "Cherry-Pick"),
        other => Err(format!("不支持的 Cherry-Pick 操作: {other}")),
    }
}

pub fn revert_commit(root: &str, hash: &str) -> Result<GitOpOutcome, String> {
    let clean_hash = hash.trim();
    if clean_hash.is_empty()
        || clean_hash.starts_with('-')
        || clean_hash.chars().any(char::is_whitespace)
    {
        return Err("无效的提交哈希".to_string());
    }
    let repo = open_repo(root)?;
    let commit = repo
        .revparse_single(clean_hash)
        .and_then(|o| o.peel_to_commit())
        .map_err(|e| format!("无法查找提交 '{clean_hash}': {e}"))?;
    let mut opts = git2::RevertOptions::new();
    if commit.parent_count() > 1 {
        opts.mainline(1);
    }
    repo.revert(&commit, Some(&mut opts))
        .map_err(|e| format!("Revert 失败: {e}"))?;
    let summary = commit.summary().unwrap_or(clean_hash);
    let fallback = format!("Revert \"{summary}\"\n\nThis reverts commit {}.", commit.id());
    finish_sequencer_commit(&repo, &fallback)
}

pub fn revert_action(root: &str, action: &str) -> Result<GitOpOutcome, String> {
    let repo = open_repo(root)?;
    match action {
        "continue" => finish_sequencer_commit(&repo, "Revert commit"),
        "abort" => abort_sequencer_op(&repo, "Revert"),
        other => Err(format!("不支持的 Revert 操作: {other}")),
    }
}

pub fn stash_list(root: &str) -> Result<Vec<GitStashEntry>, String> {
    let mut repo = open_repo(root)?;
    let mut raw_entries: Vec<(usize, String, Oid)> = Vec::new();
    repo.stash_foreach(|index, name, oid| {
        raw_entries.push((index, name.to_string(), *oid));
        true
    })
    .map_err(|e| format!("读取 Stash 列表失败: {e}"))?;

    let now = now_secs();
    let mut out = Vec::with_capacity(raw_entries.len());
    for (index, subject, oid) in raw_entries {
        let (branch, message) = parse_stash_subject(&subject);
        let date = repo
            .find_commit(oid)
            .map(|c| relative_time(c.time().seconds(), now))
            .unwrap_or_default();
        out.push(GitStashEntry {
            index,
            reference: format!("stash@{{{index}}}"),
            branch,
            message,
            date,
        });
    }
    Ok(out)
}

pub fn stash_push(
    root: &str,
    message: Option<&str>,
    include_untracked: bool,
) -> Result<String, String> {
    let mut repo = open_repo(root)?;
    let sig = resolve_signature(&repo)?;
    let mut flags = git2::StashFlags::DEFAULT;
    if include_untracked {
        flags |= git2::StashFlags::INCLUDE_UNTRACKED;
    }
    let clean_msg = message.map(str::trim).filter(|s| !s.is_empty());
    let oid = repo.stash_save2(&sig, clean_msg, Some(flags)).map_err(|e| {
        if e.code() == git2::ErrorCode::NotFound {
            "没有可暂存的本地修改".to_string()
        } else {
            format!("Stash 失败: {e}")
        }
    })?;
    Ok(format!("Saved stash {oid}"))
}

pub fn stash_apply(root: &str, index: usize, pop: bool) -> Result<GitOpOutcome, String> {
    let mut repo = open_repo(root)?;
    let mut opts = git2::StashApplyOptions::new();
    let res = if pop {
        repo.stash_pop(index, Some(&mut opts))
    } else {
        repo.stash_apply(index, Some(&mut opts))
    };
    match res {
        Ok(()) => Ok(GitOpOutcome {
            status: "ok".to_string(),
            message: format!("{} stash@{{{index}}}", if pop { "Popped" } else { "Applied" }),
            conflicts: Vec::new(),
        }),
        Err(err) => {
            if let Ok(index_ref) = repo.index() {
                if index_ref.has_conflicts() {
                    return Ok(GitOpOutcome {
                        status: "conflict".to_string(),
                        message: format!("恢复 Stash 存在冲突: {err}"),
                        conflicts: collect_index_conflicts(&index_ref),
                    });
                }
            }
            Err(format!("恢复 Stash 失败: {err}"))
        }
    }
}

pub fn stash_drop(root: &str, index: usize) -> Result<(), String> {
    let mut repo = open_repo(root)?;
    repo.stash_drop(index)
        .map_err(|e| format!("删除 Stash 失败: {e}"))
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_reset(root: String, target: String, mode: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || reset_branch(&root, &target, &mode))
        .await
        .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_cherry_pick(root: String, hash: String) -> Result<GitOpOutcome, String> {
    tokio::task::spawn_blocking(move || cherry_pick(&root, &hash))
        .await
        .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_cherry_pick_action(root: String, action: String) -> Result<GitOpOutcome, String> {
    tokio::task::spawn_blocking(move || cherry_pick_action(&root, &action))
        .await
        .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_revert(root: String, hash: String) -> Result<GitOpOutcome, String> {
    tokio::task::spawn_blocking(move || revert_commit(&root, &hash))
        .await
        .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_revert_action(root: String, action: String) -> Result<GitOpOutcome, String> {
    tokio::task::spawn_blocking(move || revert_action(&root, &action))
        .await
        .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_stash_list(root: String) -> Result<Vec<GitStashEntry>, String> {
    tokio::task::spawn_blocking(move || stash_list(&root))
        .await
        .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_stash_push(
    root: String,
    message: Option<String>,
    include_untracked: Option<bool>,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        stash_push(&root, message.as_deref(), include_untracked.unwrap_or(true))
    })
    .await
    .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_stash_apply(
    root: String,
    index: usize,
    pop: bool,
) -> Result<GitOpOutcome, String> {
    tokio::task::spawn_blocking(move || stash_apply(&root, index, pop))
        .await
        .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_stash_drop(root: String, index: usize) -> Result<(), String> {
    tokio::task::spawn_blocking(move || stash_drop(&root, index))
        .await
        .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_create_tag(
    root: String,
    name: String,
    target: Option<String>,
    message: Option<String>,
    force: bool,
) -> Result<(), String> {
    create_tag(&root, &name, target.as_deref(), message.as_deref(), force)
}

pub fn delete_tag_full(
    root: &str,
    name: &str,
    delete_remote: bool,
    remote: Option<&str>,
) -> Result<(), String> {
    let clean = name.trim();
    delete_tag(root, clean)?;
    if delete_remote {
        let repo = open_repo(root)?;
        let target_remote = match remote.map(str::trim).filter(|r| !r.is_empty() && !r.starts_with('-')) {
            Some(r) => r.to_string(),
            None => {
                let pt = resolve_push_target(&repo);
                if pt.has_remote {
                    pt.remote
                } else {
                    "origin".to_string()
                }
            }
        };
        push_delete_ref(&repo, &target_remote, &format!("refs/tags/{clean}"))?;
    }
    Ok(())
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_delete_tag(
    root: String,
    name: String,
    delete_remote: bool,
    remote: Option<String>,
) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        delete_tag_full(&root, &name, delete_remote, remote.as_deref())
    })
    .await
    .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_clone(
    url: String,
    target_dir: String,
    branch: Option<String>,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || clone(&url, &target_dir, branch.as_deref()))
        .await
        .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_clone_with_progress(
    app: tauri::AppHandle,
    cancel_state: tauri::State<'_, crate::git_clone_progress::GitCloneCancelState>,
    url: String,
    target_dir: String,
    branch: Option<String>,
    job_id: String,
) -> Result<String, String> {
    use tauri::Emitter;

    let clean_job = job_id.trim().to_string();
    let token = cancel_state.register(&clean_job);
    let _guard =
        crate::git_clone_progress::CloneJobGuard::new(cancel_state.inner(), clean_job.clone());
    let app_for_emit = app.clone();
    let emit = std::sync::Arc::new(
        move |event: crate::git_clone_progress::GitCloneProgressEvent| {
            let _ = app_for_emit.emit(crate::git_clone_progress::GIT_CLONE_PROGRESS_EVENT, event);
        },
    );
    let _ = emit(crate::git_clone_progress::make_event(
        &clean_job,
        "connecting",
        None,
        None,
        None,
        None,
        "Connecting to remote…",
    ));
    let job_for_task = clean_job.clone();
    tokio::task::spawn_blocking(move || {
        clone_with_progress(
            &url,
            &target_dir,
            branch.as_deref(),
            Some((job_for_task, emit)),
            Some(token),
        )
    })
    .await
    .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub fn git_cancel_clone(
    cancel_state: tauri::State<'_, crate::git_clone_progress::GitCloneCancelState>,
    job_id: String,
) -> bool {
    cancel_state.cancel(job_id.trim())
}

// ---- Remote write operations -------------------------------------------------

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_remote_op(root: String, op: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || match op.as_str() {
        "fetch" => {
            let repo = open_repo(&root)?;
            init_tls();
            let mut names: Vec<String> = Vec::new();
            if let Ok(remotes) = repo.remotes() {
                names = remotes.iter().flatten().map(str::to_string).collect();
            }
            if names.is_empty() {
                return Err("当前仓库尚未配置远程仓库 (remote)".to_string());
            }
            for name in &names {
                fetch_remote(&repo, name)?;
            }
            Ok(format!("已从 {} 个远程仓库拉取更新", names.len()))
        }
        "pull" => pull_current_branch(&root),
        "push" => push_current_branch(&root, false),
        _ => Err(format!("不支持的远程操作: {op}")),
    })
    .await
    .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_push_tag(
    root: String,
    name: String,
    remote: Option<String>,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let clean_name = name.trim();
        if clean_name.is_empty() || clean_name.starts_with('-') {
            return Err("无效的 Tag 名称".to_string());
        }

        let refspec = format!("refs/tags/{clean_name}:refs/tags/{clean_name}");
        let repo = open_repo(&root)?;
        if repo.find_reference(&format!("refs/tags/{clean_name}")).is_err() {
            return Err(format!("Tag 不存在: {clean_name}"));
        }

        // A caller-supplied remote must exist, otherwise fall back to the branch's
        // upstream remote like the CLI path does.
        let explicit = remote
            .as_deref()
            .map(str::trim)
            .filter(|r| !r.is_empty() && !r.starts_with('-'));
        if let Some(target) = explicit {
            if repo.find_remote(target).is_err() {
                return Err(format!("找不到远程仓库: {target}"));
            }
        }

        if let Some(target) = explicit {
            init_tls();
            // Push against the named remote directly, bypassing the default lookup.
            let mut found = repo
                .find_remote(target)
                .map_err(|e| format!("找不到远程仓库: {e}"))?;
            let mut opts = git2::PushOptions::new();
            opts.remote_callbacks(credential_callbacks());
            found
                .push(&[refspec.as_str()], Some(&mut opts))
                .map_err(|e| format!("推送 Tag 失败: {e}"))?;
            return Ok(format!("已推送 Tag {clean_name}"));
        }

        push_refspecs(&root, &[refspec], false)
    })
    .await
    .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_push_preview(root: String) -> Result<GitPushPreview, String> {
    tokio::task::spawn_blocking(move || push_preview(&root))
        .await
        .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_remote_tags(root: String, remote: Option<String>) -> Result<Vec<String>, String> {
    tokio::task::spawn_blocking(move || {
        let repo = open_repo(&root)?;
        let remote_name = match remote.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(r) => r.to_string(),
            None => {
                let target = resolve_push_target(&repo);
                if !target.has_remote {
                    return Ok(vec![]);
                }
                target.remote
            }
        };
        let mut remote_obj = repo
            .find_remote(&remote_name)
            .map_err(|e| format!("找不到远程仓库 {remote_name}: {e}"))?;
        let conn = remote_obj
            .connect_auth(git2::Direction::Fetch, Some(credential_callbacks()), None)
            .map_err(|e| format!("连接远程仓库失败: {e}"))?;
        let list = conn
            .list()
            .map_err(|e| format!("读取远端引用失败: {e}"))?;
        let mut tags = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for head in list {
            let name = head.name();
            if let Some(tag_name) = name.strip_prefix("refs/tags/") {
                if !tag_name.is_empty() && !tag_name.ends_with("^{}") && seen.insert(tag_name.to_string()) {
                    tags.push(tag_name.to_string());
                }
            }
        }
        Ok(tags)
    })
    .await
    .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
pub async fn git_push(
    root: String,
    push_tags: String,
    force: bool,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let mut outputs: Vec<String> = Vec::new();

        let repo = open_repo(&root)?;
        let target = resolve_push_target(&repo);
        if !target.has_remote {
            return Err("当前仓库尚未配置远程仓库 (remote)".to_string());
        }
        let head_oid = repo.head().ok().and_then(|h| h.target());
        drop(repo);

        if target.branch.is_empty() {
            if push_tags == "none" {
                return Err("当前处于游离 HEAD 状态，无法直接推送分支".to_string());
            }
        } else {
            outputs.push(push_current_branch(&root, force)?);
        }

        match push_tags.as_str() {
            "all" => {
                let all = tags(&root)?;
                let spec: Vec<String> = all
                    .iter()
                    .map(|t| format!("refs/tags/{t}:refs/tags/{t}"))
                    .collect();
                if !spec.is_empty() {
                    outputs.push(push_refspecs(&root, &spec, false)?);
                }
            }
            "current" => {
                let reachable = match (head_oid, open_repo(&root)) {
                    (Some(oid), Ok(repo)) => tags_reachable_from(&repo, oid),
                    _ => Vec::new(),
                };
                let spec: Vec<String> = reachable
                    .iter()
                    .map(|t| format!("refs/tags/{t}:refs/tags/{t}"))
                    .collect();
                if !spec.is_empty() {
                    outputs.push(push_refspecs(&root, &spec, false)?);
                }
            }
            "none" => {}
            other => return Err(format!("不支持的 push_tags 模式: {other}")),
        }

        Ok(outputs.join("\n"))
    })
    .await
    .map_err(|e| format!("Git 任务执行异常: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::{Path, PathBuf};

    struct TempRepo {
        dir: PathBuf,
        repo: Repository,
    }

    impl TempRepo {
        fn new(label: &str) -> Self {
            let dir = std::env::temp_dir().join(format!(
                "houxue-libgit2-{label}-{}",
                uuid::Uuid::new_v4()
            ));
            let repo = Repository::init(&dir).unwrap();
            {
                let mut cfg = repo.config().unwrap();
                cfg.set_str("user.name", "Tester").unwrap();
                cfg.set_str("user.email", "tester@example.com").unwrap();
                // Keep checkout byte-exact on Windows; mobile never sets autocrlf.
                cfg.set_str("core.autocrlf", "false").unwrap();
            }
            Self { dir, repo }
        }

        fn root(&self) -> String {
            self.dir.to_string_lossy().to_string()
        }

        fn write(&self, name: &str, content: &str) {
            let path = self.dir.join(name);
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent).unwrap();
            }
            std::fs::write(path, content).unwrap();
        }

        fn commit(&self, message: &str) -> Oid {
            let mut index = self.repo.index().unwrap();
            index
                .add_all(["*"].iter(), git2::IndexAddOption::DEFAULT, None)
                .unwrap();
            index.write().unwrap();
            let tree_id = index.write_tree().unwrap();
            let tree = self.repo.find_tree(tree_id).unwrap();
            let sig = git2::Signature::now("Tester", "tester@example.com").unwrap();
            let parents: Vec<Commit> = match self
                .repo
                .head()
                .ok()
                .and_then(|h| h.peel_to_commit().ok())
            {
                Some(c) => vec![c],
                None => vec![],
            };
            let parent_refs: Vec<&Commit> = parents.iter().collect();
            self.repo
                .commit(Some("HEAD"), &sig, &sig, message, &tree, &parent_refs)
                .unwrap()
        }
    }

    impl Drop for TempRepo {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    #[test]
    fn links_libgit2_and_creates_repository() {
        let gitdir = engine_probe().expect("libgit2 probe failed");
        assert!(gitdir.ends_with(".git/") || gitdir.ends_with(".git\\"));
    }

    #[test]
    fn detects_repository_presence() {
        let dir = std::env::temp_dir().join(format!(
            "houxue-libgit2-detect-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        assert!(!is_repository(&dir));

        Repository::init(&dir).unwrap();
        assert!(is_repository(&dir));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn status_reports_untracked_staged_and_modified() {
        let fixture = TempRepo::new("status");
        let root = fixture.root();

        fixture.write("notes.md", "# hello\n");
        let untracked = status(&root).unwrap();
        assert!(untracked.is_repo);
        assert_eq!(untracked.unstaged.len(), 1);
        assert!(untracked.unstaged[0].untracked);
        assert_eq!(untracked.unstaged[0].status, "A");
        assert_eq!(untracked.unstaged[0].path, "notes.md");

        fixture.commit("initial commit");

        fixture.write("notes.md", "# hello\n\nmore\n");
        fixture.write("fresh.md", "new\n");
        let dirty = status(&root).unwrap();
        assert!(!dirty.branch.is_empty());

        let modified = dirty
            .unstaged
            .iter()
            .find(|e| e.path == "notes.md")
            .expect("notes.md should be modified");
        assert_eq!(modified.status, "M");
        assert!(!modified.untracked);

        let fresh = dirty
            .unstaged
            .iter()
            .find(|e| e.path == "fresh.md")
            .expect("fresh.md should be untracked");
        assert!(fresh.untracked);
    }

    #[test]
    fn status_on_plain_directory_is_not_a_repo() {
        let dir = std::env::temp_dir().join(format!(
            "houxue-libgit2-plain-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let payload = status(dir.to_string_lossy().as_ref()).unwrap();
        assert!(!payload.is_repo);
        assert!(payload.staged.is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn log_returns_newest_first_with_limit_skip_and_filter() {
        let fixture = TempRepo::new("log");
        let root = fixture.root();

        fixture.write("a.txt", "a\n");
        fixture.commit("feat: first change");
        fixture.write("b.txt", "b\n");
        fixture.commit("fix: second change");
        fixture.write("c.txt", "c\n");
        fixture.commit("feat: third change\n\nbody line\n");

        let all = log(&root, 0, 10, None, None).unwrap();
        assert_eq!(all.len(), 3);
        assert_eq!(all[0].message, "feat: third change");
        assert_eq!(all[0].body.as_deref(), Some("body line"));
        assert_eq!(all[2].message, "feat: first change");
        assert_eq!(all[0].short_hash.len(), SHORT_HASH_LEN);
        assert!(all[0].date.ends_with("ago"));

        let paged = log(&root, 1, 1, None, None).unwrap();
        assert_eq!(paged.len(), 1);
        assert_eq!(paged[0].message, "fix: second change");

        let filtered = log(&root, 0, 10, Some("FEAT"), None).unwrap();
        assert_eq!(filtered.len(), 2);
        assert!(filtered.iter().all(|c| c.message.contains("change")));

        assert!(log(&root, 0, 0, None, None).unwrap().is_empty());
    }

    #[test]
    fn last_commit_message_returns_full_message() {
        let fixture = TempRepo::new("lastmsg");
        fixture.write("a.txt", "a\n");
        fixture.commit("subject line\n\nbody paragraph\n");

        let message = last_commit_message(&fixture.root());
        assert!(message.starts_with("subject line"));
        assert!(message.contains("body paragraph"));
    }

    #[test]
    fn branches_report_current_and_local_names() {
        let fixture = TempRepo::new("branches");
        fixture.write("a.txt", "a\n");
        fixture.commit("first");

        let list = branches(&fixture.root()).unwrap();
        let current = list.iter().find(|b| b.current).expect("current branch");
        assert!(!current.remote);
        assert!(!current.name.is_empty());
    }

    #[test]
    fn branches_surface_unborn_head_in_empty_repo() {
        let fixture = TempRepo::new("unborn");
        let list = branches(&fixture.root()).unwrap();
        assert_eq!(list.len(), 1);
        assert!(list[0].current);
        assert!(!list[0].name.is_empty());
    }

    #[test]
    fn tags_are_listed_newest_first() {
        let fixture = TempRepo::new("tags");
        fixture.write("a.txt", "a\n");
        let first = fixture.commit("first");
        fixture.write("b.txt", "b\n");
        let second = fixture.commit("second");

        let old_sig = git2::Signature::new(
            "Tester",
            "tester@example.com",
            &git2::Time::new(1_600_000_000, 0),
        )
        .unwrap();
        let new_sig = git2::Signature::new(
            "Tester",
            "tester@example.com",
            &git2::Time::new(1_700_000_000, 0),
        )
        .unwrap();

        let first_obj = fixture.repo.find_object(first, None).unwrap();
        let second_obj = fixture.repo.find_object(second, None).unwrap();
        fixture
            .repo
            .tag("v1.0.0", &first_obj, &old_sig, "first release", false)
            .unwrap();
        fixture
            .repo
            .tag("v1.1.0", &second_obj, &new_sig, "second release", false)
            .unwrap();

        let list = tags(&fixture.root()).unwrap();
        assert_eq!(list, vec!["v1.1.0".to_string(), "v1.0.0".to_string()]);
    }

    #[test]
    fn commit_files_reports_added_then_modified() {
        let fixture = TempRepo::new("commitfiles");
        fixture.write("a.txt", "a\n");
        fixture.write("b.txt", "b\n");
        let first = fixture.commit("first");

        let added = commit_files(&fixture.root(), &first.to_string()).unwrap();
        assert_eq!(added.len(), 2);
        assert!(added.iter().all(|f| f.status == "A"));

        fixture.write("a.txt", "a changed\n");
        let second = fixture.commit("second");

        let modified = commit_files(&fixture.root(), &second.to_string()).unwrap();
        assert_eq!(modified.len(), 1);
        assert_eq!(modified[0].path, "a.txt");
        assert_eq!(modified[0].status, "M");
    }

    #[test]
    fn commit_branches_contains_head_and_rejects_bad_hash() {
        let fixture = TempRepo::new("commitbr");
        fixture.write("a.txt", "a\n");
        let first = fixture.commit("first");

        let list = commit_branches(&fixture.root(), &first.to_string()).unwrap();
        assert!(list.contains(&"HEAD".to_string()));

        assert!(commit_branches(&fixture.root(), "--evil").is_err());
        assert!(commit_files(&fixture.root(), "").is_err());
    }

    #[test]
    fn init_creates_a_repository() {
        let dir = std::env::temp_dir().join(format!(
            "houxue-libgit2-init-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let root = dir.to_string_lossy().to_string();

        assert!(!status(&root).unwrap().is_repo);
        init(&root).unwrap();
        assert!(status(&root).unwrap().is_repo);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn stage_commit_and_amend_round_trip() {
        let fixture = TempRepo::new("stagecommit");
        let root = fixture.root();
        fixture.write("a.txt", "hello\n");

        stage(&root, &["a.txt".to_string()]).unwrap();
        let staged = status(&root).unwrap();
        assert_eq!(staged.staged.len(), 1);
        assert_eq!(staged.staged[0].status, "A");

        let short = commit(&root, "first commit", false).unwrap();
        assert_eq!(short.len(), SHORT_HASH_LEN);
        assert!(!status(&root)
            .unwrap()
            .staged
            .iter()
            .any(|e| e.path == "a.txt"));

        fixture.write("b.txt", "b\n");
        stage(&root, &["b.txt".to_string()]).unwrap();
        commit(&root, "second commit", false).unwrap();
        assert_eq!(log(&root, 0, 10, None, None).unwrap().len(), 2);

        fixture.write("b.txt", "b2\n");
        stage(&root, &["b.txt".to_string()]).unwrap();
        commit(&root, "second amended", true).unwrap();

        let entries = log(&root, 0, 10, None, None).unwrap();
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].message, "second amended");

        assert!(commit(&root, "   ", false).is_err());
    }

    #[test]
    fn stage_handles_deleted_files() {
        let fixture = TempRepo::new("stagedelete");
        let root = fixture.root();
        fixture.write("a.txt", "a\n");
        fixture.write("b.txt", "b\n");
        fixture.commit("first");

        std::fs::remove_file(fixture.dir.join("b.txt")).unwrap();
        stage(&root, &["b.txt".to_string()]).unwrap();

        let payload = status(&root).unwrap();
        let deleted = payload
            .staged
            .iter()
            .find(|e| e.path == "b.txt")
            .expect("b.txt deletion should be staged");
        assert_eq!(deleted.status, "D");
    }

    #[test]
    fn unstage_removes_file_from_index_without_touching_worktree() {
        let fixture = TempRepo::new("unstage");
        let root = fixture.root();
        fixture.write("a.txt", "a\n");

        stage(&root, &["a.txt".to_string()]).unwrap();
        assert_eq!(status(&root).unwrap().staged.len(), 1);

        unstage(&root, &["a.txt".to_string()]).unwrap();

        let after = status(&root).unwrap();
        assert!(after.staged.is_empty());
        assert!(after
            .unstaged
            .iter()
            .any(|e| e.path == "a.txt" && e.untracked));
        assert!(fixture.dir.join("a.txt").exists());
    }

    #[test]
    fn rollback_discards_worktree_edits() {
        let fixture = TempRepo::new("rollback");
        let root = fixture.root();
        fixture.write("a.txt", "original\n");
        fixture.commit("first");

        fixture.write("a.txt", "changed\n");
        assert!(status(&root)
            .unwrap()
            .unstaged
            .iter()
            .any(|e| e.path == "a.txt"));

        rollback(&root, &["a.txt".to_string()], &[]).unwrap();

        let content = std::fs::read_to_string(fixture.dir.join("a.txt")).unwrap();
        assert_eq!(content, "original\n");
        assert!(status(&root).unwrap().unstaged.is_empty());

        assert!(rollback(&root, &[], &["../escape.txt".to_string()]).is_err());
    }

    #[test]
    fn create_branch_and_checkout_switch_head() {
        let fixture = TempRepo::new("checkout");
        let root = fixture.root();
        fixture.write("a.txt", "a\n");
        fixture.commit("first");

        let original = branches(&root)
            .unwrap()
            .into_iter()
            .find(|b| b.current)
            .expect("current branch")
            .name;

        create_branch(&root, "feature", None, true).unwrap();
        assert!(branches(&root)
            .unwrap()
            .iter()
            .any(|b| b.name == "feature" && b.current));

        checkout(&root, &original).unwrap();
        assert!(branches(&root)
            .unwrap()
            .iter()
            .any(|b| b.name == original && b.current));

        assert!(create_branch(&root, "-bad", None, true).is_err());
    }

    #[test]
    fn create_and_delete_tags() {
        let fixture = TempRepo::new("tagwrite");
        let root = fixture.root();
        fixture.write("a.txt", "a\n");
        fixture.commit("first");

        create_tag(&root, "v2.0.0", None, None, false).unwrap();
        assert!(tags(&root).unwrap().contains(&"v2.0.0".to_string()));

        create_tag(&root, "v2.1.0", None, Some("annotated"), false).unwrap();
        assert!(tags(&root).unwrap().contains(&"v2.1.0".to_string()));

        delete_tag(&root, "v2.0.0").unwrap();
        assert!(!tags(&root).unwrap().contains(&"v2.0.0".to_string()));

        assert!(create_tag(&root, "-bad", None, None, false).is_err());
        assert!(delete_tag(&root, "").is_err());
    }

    #[test]
    fn diff_content_tracks_worktree_and_index() {
        let fixture = TempRepo::new("diff");
        let root = fixture.root();
        fixture.write("a.txt", "line1\n");
        fixture.commit("first");

        fixture.write("a.txt", "line1\nline2\n");
        let unstaged = diff_content(&root, "a.txt", false, None).unwrap();
        assert!(!unstaged.is_image);
        assert!(!unstaged.is_large);
        assert_eq!(unstaged.status, "M");
        assert_eq!(unstaged.old_text, "line1\n");
        assert_eq!(unstaged.new_text, "line1\nline2\n");

        stage(&root, &["a.txt".to_string()]).unwrap();
        let staged = diff_content(&root, "a.txt", true, None).unwrap();
        assert_eq!(staged.old_text, "line1\n");
        assert_eq!(staged.new_text, "line1\nline2\n");
    }

    #[test]
    fn diff_content_handles_commit_mode_and_root_commit() {
        let fixture = TempRepo::new("diffcommit");
        let root = fixture.root();
        fixture.write("a.txt", "v1\n");
        let first = fixture.commit("first");
        fixture.write("a.txt", "v2\n");
        let second = fixture.commit("second");

        let at_second = diff_content(&root, "a.txt", false, Some(&second.to_string())).unwrap();
        assert_eq!(at_second.old_text, "v1\n");
        assert_eq!(at_second.new_text, "v2\n");

        let at_first = diff_content(&root, "a.txt", false, Some(&first.to_string())).unwrap();
        assert_eq!(at_first.old_text, "");
        assert_eq!(at_first.new_text, "v1\n");
        assert_eq!(at_first.status, "A");

        assert!(diff_content(&root, "a.txt", false, Some("--bad")).is_err());
    }

    #[test]
    fn diff_content_marks_binary_payload_as_large() {
        let fixture = TempRepo::new("diffbin");
        let root = fixture.root();
        fixture.write("a.txt", "text\n");
        fixture.commit("first");

        std::fs::write(fixture.dir.join("a.txt"), [0u8, 1, 2, 3, 0, 5]).unwrap();
        let payload = diff_content(&root, "a.txt", false, None).unwrap();
        assert!(payload.is_large);
        assert!(!payload.is_image);
        assert!(payload.old_text.is_empty());
    }

    #[test]
    fn diff_content_encodes_images_as_data_urls() {
        let fixture = TempRepo::new("diffimg");
        let root = fixture.root();
        std::fs::write(fixture.dir.join("logo.png"), b"\x89PNG\r\n\x1a\nstub").unwrap();

        let payload = diff_content(&root, "logo.png", false, None).unwrap();
        assert!(payload.is_image);
        assert!(payload
            .new_image_url
            .as_deref()
            .unwrap_or("")
            .starts_with("data:image/png;base64,"));
        assert!(payload.old_image_url.is_none());
    }

    #[test]
    fn clone_creates_working_copy_and_rejects_non_empty_target() {
        let source = TempRepo::new("clonesrc");
        source.write("a.txt", "hello\n");
        source.commit("first");

        let target = std::env::temp_dir().join(format!(
            "houxue-clone-{}",
            uuid::Uuid::new_v4()
        ));
        let cloned = clone(&source.root(), target.to_string_lossy().as_ref(), None).unwrap();

        assert!(Path::new(&cloned).join("a.txt").exists());
        // A fresh clone inherits the machine's global autocrlf, exactly like
        // `git clone`, so compare content modulo the line ending.
        let content = std::fs::read_to_string(Path::new(&cloned).join("a.txt")).unwrap();
        assert_eq!(content.trim_end(), "hello");

        assert!(clone(&source.root(), &cloned, None).is_err());
        assert!(clone("   ", target.to_string_lossy().as_ref(), None).is_err());

        let _ = std::fs::remove_dir_all(&target);
    }

    fn bare_remote(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "houxue-libgit2-{label}-{}",
            uuid::Uuid::new_v4()
        ));
        Repository::init_bare(&dir).unwrap();
        dir
    }

    fn set_identity(root: &Path) {
        let repo = Repository::open(root).unwrap();
        let mut cfg = repo.config().unwrap();
        cfg.set_str("user.name", "Other").unwrap();
        cfg.set_str("user.email", "other@example.com").unwrap();
        cfg.set_str("core.autocrlf", "false").unwrap();
    }

    fn branch_of(root: &Path) -> String {
        Repository::open(root)
            .unwrap()
            .head()
            .unwrap()
            .shorthand()
            .unwrap()
            .to_string()
    }

    #[test]
    fn push_publishes_branch_and_records_upstream() {
        let remote_dir = bare_remote("push-remote");
        let work = TempRepo::new("push-work");
        work.write("a.txt", "one\n");
        work.commit("first");
        let root = work.root();
        let root_path = PathBuf::from(&root);
        {
            let repo = Repository::open(&root_path).unwrap();
            repo.remote("origin", remote_dir.to_str().unwrap()).unwrap();
        }

        // Before the first push there is no upstream, so every commit is pending.
        let preview = push_preview(&root).unwrap();
        assert!(preview.has_remote);
        assert!(!preview.has_upstream);
        assert_eq!(preview.commits.len(), 1);

        let message = push_current_branch(&root, false).unwrap();
        assert!(message.contains("origin"));

        let branch = branch_of(&root_path);
        let bare = Repository::open(&remote_dir).unwrap();
        assert!(
            bare.find_reference(&format!("refs/heads/{branch}")).is_ok(),
            "remote is missing refs/heads/{branch}"
        );

        // The push records branch.<name>.remote/merge, so the next preview is empty.
        let after = push_preview(&root).unwrap();
        assert!(after.has_upstream);
        assert!(after.commits.is_empty());
        assert_eq!(after.remote_branch, branch);

        let _ = std::fs::remove_dir_all(&remote_dir);
    }

    #[test]
    fn pull_fast_forwards_work_tree_from_remote() {
        let remote_dir = bare_remote("pull-remote");
        let work = TempRepo::new("pull-work");
        work.write("a.txt", "one\n");
        work.commit("first");
        let root = work.root();
        let root_path = PathBuf::from(&root);
        {
            let repo = Repository::open(&root_path).unwrap();
            repo.remote("origin", remote_dir.to_str().unwrap()).unwrap();
        }
        push_current_branch(&root, false).unwrap();

        // A second clone pushes a new file; the first working copy must see it.
        let clone_target = std::env::temp_dir().join(format!(
            "houxue-libgit2-pull-clone-{}",
            uuid::Uuid::new_v4()
        ));
        let cloned = clone(
            remote_dir.to_str().unwrap(),
            clone_target.to_string_lossy().as_ref(),
            None,
        )
        .unwrap();
        let cloned_path = PathBuf::from(&cloned);
        set_identity(&cloned_path);
        std::fs::write(cloned_path.join("b.txt"), "two\n").unwrap();
        stage(&cloned, &["b.txt".to_string()]).unwrap();
        commit(&cloned, "add b", false).unwrap();
        push_current_branch(&cloned, false).unwrap();

        let message = pull_current_branch(&root).unwrap();
        assert!(
            message.starts_with("Fast-forward"),
            "expected a fast-forward, got: {message}"
        );
        assert!(root_path.join("b.txt").exists());
        assert_eq!(
            std::fs::read_to_string(root_path.join("a.txt"))
                .unwrap()
                .trim_end(),
            "one"
        );

        // A second pull has nothing to do.
        let again = pull_current_branch(&root).unwrap();
        assert_eq!(again, "Already up to date.");

        let _ = std::fs::remove_dir_all(&remote_dir);
        let _ = std::fs::remove_dir_all(&clone_target);
    }

    #[test]
    fn push_preview_lists_reachable_tags() {
        let work = TempRepo::new("preview-tags");
        work.write("a.txt", "one\n");
        work.commit("first");
        let root = work.root();
        create_tag(&root, "v1", None, None, false).unwrap();

        let preview = push_preview(&root).unwrap();
        assert!(preview.all_tags.contains(&"v1".to_string()));
        assert!(preview.current_branch_tags.contains(&"v1".to_string()));
        // No remote configured: preview must not panic, just report no remote.
        assert!(!preview.has_remote);
    }

    #[test]
    fn resolve_signature_uses_identity_fallback_when_repo_unconfigured() {
        let dir = std::env::temp_dir().join(format!(
            "houxue-libgit2-ident-{}",
            uuid::Uuid::new_v4()
        ));
        let repo = Repository::init(&dir).unwrap();
        // Force empty local name/email in case the test machine has global ~/.gitconfig
        {
            let mut cfg = repo.config().unwrap();
            cfg.set_str("user.name", "").unwrap();
            cfg.set_str("user.email", "").unwrap();
        }
        let id_path = dir.join("git_identity.json");
        assert!(resolve_signature_with_fallback(&repo, Some(&id_path)).is_err());

        crate::git_credentials::save_identity_to_path(
            &id_path,
            "Pad Author",
            "pad@houxue.app",
        )
        .unwrap();
        let sig = resolve_signature_with_fallback(&repo, Some(&id_path)).unwrap();
        assert_eq!(sig.name(), Some("Pad Author"));
        assert_eq!(sig.email(), Some("pad@houxue.app"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn libgit2_reset_cherry_pick_revert_and_stash_round_trip() {
        let work = TempRepo::new("adv-libgit2");
        work.write("a.txt", "base\n");
        let c1 = work.commit("c1");
        let c1_hex = c1.to_string();
        let root = work.root();
        let default_branch = status(&root).unwrap().branch;

        work.write("a.txt", "main line\n");
        work.commit("c2");

        create_branch(&root, "side", Some(&c1_hex), true).unwrap();
        work.write("b.txt", "feature b\n");
        let side_b = work.commit("side b").to_string();

        work.write("a.txt", "side conflict\n");
        let side_conflict = work.commit("side conflict").to_string();

        checkout(&root, &default_branch).unwrap();

        // Clean cherry-pick & revert
        let cp = cherry_pick(&root, &side_b).unwrap();
        assert_eq!(cp.status, "ok");
        assert!(work.dir.join("b.txt").exists());

        let cp_head = log(&root, 0, 5, None, Some("HEAD")).unwrap()[0].hash.clone();
        let rv = revert_commit(&root, &cp_head).unwrap();
        assert_eq!(rv.status, "ok");
        assert!(!work.dir.join("b.txt").exists());

        // Conflicting cherry-pick & abort
        let cp_conf = cherry_pick(&root, &side_conflict).unwrap();
        assert_eq!(cp_conf.status, "conflict");
        assert_eq!(status(&root).unwrap().operation_state, "cherry-picking");
        let aborted = cherry_pick_action(&root, "abort").unwrap();
        assert_eq!(aborted.status, "ok");
        assert_eq!(status(&root).unwrap().operation_state, "none");

        // Reset mixed / hard
        work.write("a.txt", "edited\n");
        stage(&root, &["a.txt".to_string()]).unwrap();
        reset_branch(&root, &c1_hex, "mixed").unwrap();
        let st = status(&root).unwrap();
        assert!(st.staged.is_empty());
        assert_eq!(st.unstaged.len(), 1);

        // Stash push with untracked, list, pop
        work.write("untracked.txt", "hello\n");
        stash_push(&root, Some("wip libgit2"), true).unwrap();
        assert!(!work.dir.join("untracked.txt").exists());
        let stashes = stash_list(&root).unwrap();
        assert_eq!(stashes.len(), 1);
        assert_eq!(stashes[0].message, "wip libgit2");

        let popped = stash_apply(&root, 0, true).unwrap();
        assert_eq!(popped.status, "ok");
        assert!(work.dir.join("untracked.txt").exists());
        assert!(stash_list(&root).unwrap().is_empty());

        reset_branch(&root, &c1_hex, "hard").unwrap();
        assert_eq!(
            log(&root, 0, 5, None, Some("HEAD")).unwrap()[0].hash,
            c1_hex
        );
    }

    #[test]
    fn libgit2_deletes_local_branch_and_rejects_head() {
        let work = TempRepo::new("del-branch-libgit2");
        work.write("a.txt", "base\n");
        work.commit("c1");
        let root = work.root();
        let default_branch = status(&root).unwrap().branch;

        create_branch(&root, "feat/tmp", None, false).unwrap();
        assert!(branches(&root).unwrap().iter().any(|b| b.name == "feat/tmp"));

        // Reject deleting current HEAD branch
        assert!(delete_branch(&root, &default_branch, false, false, false).is_err());

        // Delete non-HEAD local branch
        delete_branch(&root, "feat/tmp", false, false, false).unwrap();
        assert!(!branches(&root).unwrap().iter().any(|b| b.name == "feat/tmp"));
    }

    #[test]
    fn libgit2_merge_ff_no_ff_squash_and_conflict_resolve() {
        let work = TempRepo::new("merge-libgit2");
        work.write("a.txt", "line1\n");
        work.commit("base");
        let root = work.root();
        let main_branch = status(&root).unwrap().branch;

        // 1. Fast-forward merge
        create_branch(&root, "feat/ff", None, true).unwrap();
        work.write("ff.txt", "fast\n");
        work.commit("ff commit");
        checkout(&root, &main_branch).unwrap();
        let ff_res = merge_branch(&root, "feat/ff", false, false, false, true).unwrap();
        assert_eq!(ff_res.status, "ok");
        assert!(work.dir.join("ff.txt").exists());

        // 2. --no-ff merge creates a 2-parent merge commit
        create_branch(&root, "feat/noff", None, true).unwrap();
        work.write("noff.txt", "noff\n");
        work.commit("noff commit");
        checkout(&root, &main_branch).unwrap();
        let noff_res = merge_branch(&root, "feat/noff", true, false, false, false).unwrap();
        assert_eq!(noff_res.status, "ok");
        let repo = Repository::open(&work.dir).unwrap();
        let head_commit = repo.head().unwrap().peel_to_commit().unwrap();
        assert_eq!(head_commit.parent_count(), 2);

        // 3. Conflict -> resolve ours -> continue
        create_branch(&root, "feat/conflict", None, true).unwrap();
        work.write("a.txt", "theirs\n");
        work.commit("theirs change");
        checkout(&root, &main_branch).unwrap();
        work.write("a.txt", "ours\n");
        work.commit("ours change");

        let conflict_res = merge_branch(&root, "feat/conflict", false, false, false, false).unwrap();
        assert_eq!(conflict_res.status, "conflict");
        assert!(conflict_res.conflicts.contains(&"a.txt".to_string()));
        assert_eq!(status(&root).unwrap().operation_state, "merging");

        resolve_conflict(&root, "a.txt", "theirs").unwrap();
        assert_eq!(
            std::fs::read_to_string(work.dir.join("a.txt")).unwrap(),
            "theirs\n"
        );
        let cont = merge_action(&root, "continue").unwrap();
        assert_eq!(cont.status, "ok");
        assert_eq!(status(&root).unwrap().operation_state, "none");
    }

    #[test]
    fn libgit2_rebase_clean_and_conflict_abort_continue() {
        let work = TempRepo::new("rebase-libgit2");
        work.write("a.txt", "base\n");
        work.commit("base");
        let root = work.root();
        let main_branch = status(&root).unwrap().branch;

        create_branch(&root, "feat/rb", None, true).unwrap();
        work.write("b.txt", "feature\n");
        work.commit("feat b");

        checkout(&root, &main_branch).unwrap();
        work.write("c.txt", "main c\n");
        work.commit("main c");

        // Clean rebase
        checkout(&root, "feat/rb").unwrap();
        let ok = rebase_onto(&root, &main_branch, false).unwrap();
        assert_eq!(ok.status, "ok");
        assert!(work.dir.join("b.txt").exists());
        assert!(work.dir.join("c.txt").exists());

        // Conflict rebase -> resolve -> continue
        work.write("a.txt", "feat-a\n");
        work.commit("feat modifies a");
        checkout(&root, &main_branch).unwrap();
        work.write("a.txt", "main-a\n");
        work.commit("main modifies a");

        checkout(&root, "feat/rb").unwrap();
        let conf = rebase_onto(&root, &main_branch, false).unwrap();
        assert_eq!(conf.status, "conflict");
        assert_eq!(status(&root).unwrap().operation_state, "rebasing");

        resolve_conflict(&root, "a.txt", "theirs").unwrap();
        let cont = rebase_action(&root, "continue").unwrap();
        assert_eq!(cont.status, "ok");
        assert_eq!(status(&root).unwrap().operation_state, "none");
        assert_eq!(
            std::fs::read_to_string(work.dir.join("a.txt")).unwrap(),
            "feat-a\n"
        );
    }

    #[test]
    fn libgit2_deletes_remote_branch_and_remote_tag_round_trip() {
        let remote_dir = std::env::temp_dir().join(format!(
            "houxue-del-remote-bare-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&remote_dir).unwrap();
        let _bare = Repository::init_bare(&remote_dir).unwrap();
        let work = TempRepo::new("del-remote-work");
        work.write("a.txt", "init\n");
        work.commit("init");
        let root = work.root();
        let main_branch = status(&root).unwrap().branch;

        {
            let repo = Repository::open(&work.dir).unwrap();
            repo.remote("origin", &remote_dir.to_string_lossy()).unwrap();
        }
        push_current_branch(&root, false).unwrap();

        // Push a feature branch and a tag to origin
        create_branch(&root, "feat/remote-del", None, true).unwrap();
        work.write("r.txt", "remote\n");
        work.commit("remote branch commit");
        push_current_branch(&root, false).unwrap();
        create_tag(&root, "v-remote-del", None, None, false).unwrap();
        push_refspecs(
            &root,
            &["refs/tags/v-remote-del:refs/tags/v-remote-del".to_string()],
            false,
        )
        .unwrap();

        // Add a local commit ahead of upstream so force=false must reject deletion
        work.write("ahead.txt", "ahead of upstream\n");
        work.commit("unpushed local commit");

        // Switch back to main so feat/remote-del can be deleted
        checkout(&root, &main_branch).unwrap();

        // Unmerged & ahead-of-upstream local branch should fail without force, succeed with force + delete_remote
        assert!(delete_branch(&root, "feat/remote-del", false, false, false).is_err());
        delete_branch(&root, "feat/remote-del", false, true, true).unwrap();

        let bare_check = Repository::open_bare(&remote_dir).unwrap();
        assert!(bare_check.find_reference("refs/heads/feat/remote-del").is_err());

        // Delete tag locally + remotely
        delete_tag_full(&root, "v-remote-del", true, Some("origin")).unwrap();
        assert!(bare_check.find_reference("refs/tags/v-remote-del").is_err());

        let _ = std::fs::remove_dir_all(&remote_dir);
    }
}
