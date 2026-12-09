//! In-process Git engine backed by libgit2 (`git2` crate).
//!
//! Mobile targets cannot shell out to a system `git` binary, so every command
//! exposed by [`crate::git`] needs a libgit2 counterpart here. The Windows
//! desktop build keeps using the CLI implementation; both are expected to
//! satisfy the same behaviour tests.

use crate::git::{
    split_name_dir, BranchInfo, CommitEntry, CommitFileEntry, GitFileEntry, GitStatusPayload,
};
use git2::{
    BranchType, Commit, Delta, DiffOptions, Oid, Repository, Sort, Status, StatusOptions,
};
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

    for entry in statuses.iter() {
        let flags = entry.status();
        let raw = entry.path().unwrap_or("").replace('\\', "/");
        if raw.is_empty() {
            continue;
        }

        // A conflicted entry also carries INDEX_*/WT_* bits; report it once as
        // a single "C" row like the porcelain "u " record does.
        if flags.contains(Status::CONFLICTED) {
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

    let (branch, ahead, behind) = head_summary(&repo);
    Ok(GitStatusPayload {
        is_repo: true,
        branch,
        ahead,
        behind,
        staged,
        unstaged,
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
    if limit == 0 {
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
            walk.push_glob("refs/*")
                .map_err(|e| format!("无法遍历全部引用: {e}"))?;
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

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
}
