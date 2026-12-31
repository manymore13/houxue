use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::path::{Component, Path, PathBuf};
use tokio::process::Command;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
pub(crate) const MAX_DIFF_TEXT_BYTES: usize = 1024 * 1024; // 1 MB guard
const BINARY_PROBE_BYTES: usize = 8192;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitFileEntry {
    pub path: String,
    pub name: String,
    pub dir: String,
    pub status: String,
    pub staged: bool,
    pub untracked: bool,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitStatusPayload {
    pub is_repo: bool,
    pub branch: String,
    pub ahead: u32,
    pub behind: u32,
    pub staged: Vec<GitFileEntry>,
    pub unstaged: Vec<GitFileEntry>,
    pub operation_state: String,
    pub conflicts: Vec<String>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitOpOutcome {
    pub status: String,
    pub message: String,
    pub conflicts: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitDiffPayload {
    pub path: String,
    pub status: String,
    pub is_image: bool,
    pub is_large: bool,
    pub old_text: String,
    pub new_text: String,
    pub old_image_url: Option<String>,
    pub new_image_url: Option<String>,
    pub old_size: Option<u64>,
    pub new_size: Option<u64>,
    pub old_dimensions: Option<String>,
    pub new_dimensions: Option<String>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommitEntry {
    pub hash: String,
    pub short_hash: String,
    pub author: String,
    pub email: Option<String>,
    pub date: String,
    pub timestamp: Option<i64>,
    pub message: String,
    pub body: Option<String>,
    pub refs: Option<String>,
    pub parents: Vec<String>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommitFileEntry {
    pub path: String,
    pub name: String,
    pub dir: String,
    pub status: String,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BranchInfo {
    pub name: String,
    pub current: bool,
    pub remote: bool,
    pub ahead: u32,
    pub behind: u32,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitPushPreview {
    pub branch: String,
    pub remote: String,
    pub remote_branch: String,
    pub has_upstream: bool,
    pub has_remote: bool,
    pub commits: Vec<CommitEntry>,
    pub all_tags: Vec<String>,
    pub current_branch_tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitStashEntry {
    pub index: usize,
    pub reference: String,
    pub branch: String,
    pub message: String,
    pub date: String,
}

async fn run_git(root: &str, args: &[&str]) -> Result<Vec<u8>, String> {
    let mut cmd = Command::new("git");
    cmd.env("GIT_OPTIONAL_LOCKS", "0")
        .arg("-c")
        .arg("core.quotepath=false")
        .args(args)
        .current_dir(root);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = cmd
        .output()
        .await
        .map_err(|e| format!("无法执行 git 命令: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let msg = if !stderr.is_empty() { stderr } else { stdout };
        return Err(if msg.is_empty() {
            format!("git 命令失败 (退出码 {:?})", output.status.code())
        } else {
            msg
        });
    }
    Ok(output.stdout)
}

/// Checks effective `user.name` and `user.email` in `root` with a single
/// `git config --get-regexp` invocation (last matching entry wins, matching
/// Git's own precedence rules across system / global / includeIf / local).
#[cfg(not(any(target_os = "android", target_os = "ios")))]
async fn git_identity_presence(root: &str) -> (bool, bool) {
    let mut cmd = Command::new("git");
    cmd.env("GIT_OPTIONAL_LOCKS", "0")
        .args(["config", "--get-regexp", r"^user\.(name|email)$"])
        .current_dir(root);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let Ok(output) = cmd.output().await else {
        return (false, false);
    };
    if !output.status.success() {
        return (false, false);
    }
    let mut has_name = false;
    let mut has_email = false;
    for line in String::from_utf8_lossy(&output.stdout).lines() {
        let (key, value) = match line.split_once(char::is_whitespace) {
            Some((k, v)) => (k, v),
            None => (line, ""),
        };
        let non_empty = !value.trim().is_empty();
        if key.eq_ignore_ascii_case("user.name") {
            has_name = non_empty;
        } else if key.eq_ignore_ascii_case("user.email") {
            has_email = non_empty;
        }
    }
    (has_name, has_email)
}

/// Builds `GIT_CONFIG_*` overrides for missing `user.name` / `user.email`
/// from the fallback identity stored in `git_identity.json` (Settings → Git).
///
/// Existing repo/global Git config always wins; injecting `user.name` /
/// `user.email` only when absent preserves original commit authors on
/// `commit --amend`, `rebase`, `cherry-pick`, and `revert`.
#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn build_identity_config_overrides(
    has_name: bool,
    has_email: bool,
    identity: Option<&crate::git_credentials::GitIdentity>,
    existing_count: usize,
) -> Vec<(String, String)> {
    let Some(id) = identity else {
        return Vec::new();
    };
    let mut pairs: Vec<(&str, &str)> = Vec::new();
    let name = id.name.trim();
    let email = id.email.trim();
    if !has_name && !name.is_empty() {
        pairs.push(("user.name", name));
    }
    if !has_email && !email.is_empty() {
        pairs.push(("user.email", email));
    }
    if pairs.is_empty() {
        return Vec::new();
    }
    let mut env = Vec::with_capacity(pairs.len() * 2 + 1);
    for (offset, (key, value)) in pairs.iter().enumerate() {
        let index = existing_count + offset;
        env.push((format!("GIT_CONFIG_KEY_{index}"), (*key).to_string()));
        env.push((format!("GIT_CONFIG_VALUE_{index}"), (*value).to_string()));
    }
    env.push((
        "GIT_CONFIG_COUNT".to_string(),
        (existing_count + pairs.len()).to_string(),
    ));
    env
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
async fn identity_fallback_env(
    root: &str,
    existing_extra: &[(String, String)],
) -> Vec<(String, String)> {
    let Some(identity) = crate::git_credentials::resolve_identity() else {
        return Vec::new();
    };
    let env_has_name = std::env::var_os("GIT_AUTHOR_NAME").is_some()
        && std::env::var_os("GIT_COMMITTER_NAME").is_some();
    let env_has_email = std::env::var_os("GIT_AUTHOR_EMAIL").is_some()
        && std::env::var_os("GIT_COMMITTER_EMAIL").is_some();
    let (cfg_has_name, cfg_has_email) = if env_has_name && env_has_email {
        (true, true)
    } else {
        git_identity_presence(root).await
    };
    let has_name = env_has_name || cfg_has_name;
    let has_email = env_has_email || cfg_has_email;
    let existing_count = existing_extra
        .iter()
        .rev()
        .find(|(k, _)| k == "GIT_CONFIG_COUNT")
        .and_then(|(_, v)| v.parse::<usize>().ok())
        .unwrap_or(0);
    build_identity_config_overrides(has_name, has_email, Some(&identity), existing_count)
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
async fn run_git_with_identity(root: &str, args: &[&str]) -> Result<Vec<u8>, String> {
    let id_env = identity_fallback_env(root, &[]).await;
    let mut cmd = Command::new("git");
    cmd.env("GIT_OPTIONAL_LOCKS", "0")
        .arg("-c")
        .arg("core.quotepath=false")
        .envs(id_env)
        .args(args)
        .current_dir(root);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = cmd
        .output()
        .await
        .map_err(|e| format!("无法执行 git 命令: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let msg = if !stderr.is_empty() { stderr } else { stdout };
        return Err(if msg.is_empty() {
            format!("git 命令失败 (退出码 {:?})", output.status.code())
        } else {
            msg
        });
    }
    Ok(output.stdout)
}

/// Non-interactive git execution (prevents merge/rebase --continue from opening an editor and hanging).
async fn run_git_non_interactive(root: &str, args: &[&str]) -> Result<Vec<u8>, String> {
    let mut cmd = Command::new("git");
    cmd.env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_EDITOR", "true")
        .env("GIT_SEQUENCE_EDITOR", "true")
        .arg("-c")
        .arg("core.quotepath=false")
        .arg("-c")
        .arg("core.editor=true")
        .args(args)
        .current_dir(root);
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    if !args.contains(&"--abort") {
        cmd.envs(identity_fallback_env(root, &[]).await);
    }
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = cmd
        .output()
        .await
        .map_err(|e| format!("无法执行 git 命令: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let msg = if !stderr.is_empty() { stderr } else { stdout };
        return Err(if msg.is_empty() {
            format!("git 命令失败 (退出码 {:?})", output.status.code())
        } else {
            msg
        });
    }
    Ok(output.stdout)
}

/// Config overrides that make CLI git authenticate with the token saved in
/// Settings instead of the OS credential manager.
///
/// Desktop `fetch` / `pull` / `push` / `clone` shell out to the `git` binary,
/// which falls back to GCM by default: the stored token was ignored, and a 401
/// could open an interactive prompt that hangs an operation started from the UI.
///
/// The overrides travel as `GIT_CONFIG_*` environment variables rather than
/// `-c key=value` arguments. An argument is readable by every other process on
/// the machine (Task Manager's command line, `ps`), and it used to carry the
/// `Authorization: Basic …` header in clear text.
fn auth_config_env(url: &str) -> Vec<(String, String)> {
    let Ok(parsed) = url::Url::parse(url.trim()) else {
        return Vec::new();
    };
    if !matches!(parsed.scheme(), "http" | "https") {
        return Vec::new(); // SSH remotes authenticate through the agent
    }
    let Some(host) = parsed.host_str() else {
        return Vec::new();
    };
    let Some((username, token)) = crate::git_credentials::resolve_credential_for_url(url) else {
        return Vec::new();
    };

    use base64::Engine;
    let basic = base64::engine::general_purpose::STANDARD.encode(format!("{username}:{token}"));
    let scope = match parsed.port() {
        Some(port) => format!("{}://{}:{}/", parsed.scheme(), host, port),
        None => format!("{}://{}/", parsed.scheme(), host),
    };

    config_env_pairs(vec![
        (
            format!("http.{scope}.extraheader"),
            format!("Authorization: Basic {basic}"),
        ),
        // Keep the helper from duplicating the token into the OS credential store.
        ("credential.helper".to_string(), String::new()),
    ])
}

/// Encodes `key=value` pairs as `GIT_CONFIG_COUNT` / `GIT_CONFIG_KEY_<i>` /
/// `GIT_CONFIG_VALUE_<i>` — the environment form of `git -c key=value`.
fn config_env_pairs(pairs: Vec<(String, String)>) -> Vec<(String, String)> {
    if pairs.is_empty() {
        return Vec::new();
    }
    let mut env = vec![("GIT_CONFIG_COUNT".to_string(), pairs.len().to_string())];
    for (index, (key, value)) in pairs.into_iter().enumerate() {
        env.push((format!("GIT_CONFIG_KEY_{index}"), key));
        env.push((format!("GIT_CONFIG_VALUE_{index}"), value));
    }
    env
}

async fn remote_auth_env(root: &str, remote: Option<&str>) -> Vec<(String, String)> {
    let Some(remote) = remote else {
        return Vec::new();
    };
    let Ok(bytes) = run_git(root, &["remote", "get-url", remote]).await else {
        return Vec::new();
    };
    let url = String::from_utf8_lossy(&bytes).trim().to_string();
    auth_config_env(&url)
}

/// `run_git` for network commands: non-interactive and token-aware.
async fn run_git_net(root: &str, remote: Option<&str>, args: &[&str]) -> Result<Vec<u8>, String> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    let extra = remote_auth_env(root, remote).await;
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let mut extra = remote_auth_env(root, remote).await;
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    if args.first() == Some(&"pull") {
        let id_env = identity_fallback_env(root, &extra).await;
        extra.extend(id_env);
    }

    let mut cmd = Command::new("git");
    cmd.env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "never")
        .current_dir(root)
        .arg("-c")
        .arg("core.quotepath=false")
        .arg("-c")
        .arg("credential.interactive=false");
    cmd.envs(extra);
    cmd.args(args);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = cmd
        .output()
        .await
        .map_err(|e| format!("无法执行 git 命令: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let msg = if !stderr.is_empty() { stderr } else { stdout };
        let mut msg = if msg.is_empty() {
            format!("git 命令失败 (退出码 {:?})", output.status.code())
        } else {
            msg
        };
        if looks_like_auth_failure(&msg) {
            msg.push_str("\n认证失败：请在 设置 → Git → Git Credentials 检查该主机的访问令牌");
        }
        return Err(msg);
    }
    Ok(output.stdout)
}

pub(crate) fn split_name_dir(rel: &str) -> (String, String) {
    let norm = rel.replace('\\', "/");
    match norm.rsplit_once('/') {
        Some((dir, name)) => (name.to_string(), dir.replace('/', "\\")),
        None => (norm, String::new()),
    }
}

/// Recognises the failures that just mean "no history to show" — a workspace
/// that is not a repository, or a repository without a first commit. The Log
/// view renders those as an empty list, while every other failure is reported.
fn is_empty_history_error(message: &str) -> bool {
    let lower = message.to_lowercase();
    lower.contains("not a git repository")
        || lower.contains("does not have any commits yet")
        || lower.contains("bad default revision")
        || lower.contains("ambiguous argument")
        || lower.contains("unknown revision")
}

/// Recognises git's authentication failures so the UI can point at the token.
fn looks_like_auth_failure(message: &str) -> bool {    let lower = message.to_lowercase();
    [
        "authentication failed",
        "could not read username",
        "could not read password",
        "user interactivity",
        "unable to get password",
        "401",
        "403",
    ]
    .iter()
    .any(|needle| lower.contains(needle))
}

fn map_xy_status(c: char) -> &'static str {
    match c {
        'M' => "M",
        'A' => "A",
        'D' => "D",
        'R' | 'C' => "R",
        'U' => "C",
        '?' => "A",
        _ => "M",
    }
}

pub(crate) fn has_binary_null(bytes: &[u8]) -> bool {
    bytes[..bytes.len().min(BINARY_PROBE_BYTES)].contains(&0)
}

pub(crate) fn is_safe_relative_subpath(rel: &str) -> bool {
    let p = Path::new(rel);
    if p.is_absolute() {
        return false;
    }
    !p.components()
        .any(|c| matches!(c, Component::ParentDir | Component::RootDir | Component::Prefix(_)))
}

const MAX_DIFF_PATHSPEC_COUNT: usize = 64;
const MAX_DIFF_PATHSPEC_BYTES: usize = 4096;
const MAX_CMD_PATH_COUNT: usize = 256;
const MAX_CMD_PATH_BYTES: usize = 16 * 1024;

pub(crate) fn chunk_paths(
    paths: &[String],
    max_count: usize,
    max_bytes: usize,
) -> Vec<&[String]> {
    if paths.is_empty() {
        return Vec::new();
    }
    let mut chunks = Vec::new();
    let mut start = 0;
    let mut cur_bytes = 0usize;
    for (idx, p) in paths.iter().enumerate() {
        // Reserve ~1 byte for argument separator
        let item_bytes = p.len().saturating_add(1);
        let cur_count = idx - start;
        if cur_count > 0 && (cur_count >= max_count || cur_bytes + item_bytes > max_bytes) {
            chunks.push(&paths[start..idx]);
            start = idx;
            cur_bytes = 0;
        }
        cur_bytes += item_bytes;
    }
    if start < paths.len() {
        chunks.push(&paths[start..]);
    }
    chunks
}

async fn run_git_chunked(root: &str, prefix_args: &[&str], paths: &[String]) -> Result<(), String> {
    for chunk in chunk_paths(paths, MAX_CMD_PATH_COUNT, MAX_CMD_PATH_BYTES) {
        let mut args: Vec<&str> = Vec::with_capacity(prefix_args.len() + chunk.len());
        args.extend_from_slice(prefix_args);
        for p in chunk {
            args.push(p.as_str());
        }
        run_git(root, &args).await?;
    }
    Ok(())
}

pub fn parse_porcelain_v2_z(bytes: &[u8]) -> GitStatusPayload {
    parse_porcelain_v2_z_with_candidates(bytes).0
}

/// Parses `git status --porcelain=v2 -z` and returns both the status payload
/// and unstaged tracked `M` paths whose index/worktree modes match and that are
/// normal files (`sub == "N..."`). Those paths are candidates for false
/// `core.autocrlf` stat-dirty entries and are cross-checked with `git diff`.
pub(crate) fn parse_porcelain_v2_z_with_candidates(
    bytes: &[u8],
) -> (GitStatusPayload, Vec<String>) {
    let raw = String::from_utf8_lossy(bytes);
    let records: Vec<&str> = raw.split('\0').collect();

    let mut branch = "HEAD".to_string();
    let mut ahead: u32 = 0;
    let mut behind: u32 = 0;
    let mut staged = Vec::new();
    let mut unstaged = Vec::new();
    let mut conflicts = Vec::new();
    let mut phantom_candidates = Vec::new();

    let mut i = 0;
    while i < records.len() {
        let rec = records[i];
        i += 1;
        if rec.is_empty() {
            continue;
        }
        if let Some(rest) = rec.strip_prefix("# branch.head ") {
            branch = rest.trim().to_string();
        } else if let Some(rest) = rec.strip_prefix("# branch.ab ") {
            for part in rest.split_whitespace() {
                if let Some(a) = part.strip_prefix('+') {
                    ahead = a.parse().unwrap_or(0);
                } else if let Some(b) = part.strip_prefix('-') {
                    behind = b.parse().unwrap_or(0);
                }
            }
        } else if rec.starts_with("1 ") {
            // 1 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <path>
            let parts: Vec<&str> = rec.splitn(9, ' ').collect();
            if parts.len() == 9 {
                let xy: Vec<char> = parts[1].chars().collect();
                let x = xy.first().copied().unwrap_or('.');
                let y = xy.get(1).copied().unwrap_or('.');
                let path = parts[8].replace('\\', "/");
                let (name, dir) = split_name_dir(&path);

                if x != '.' {
                    staged.push(GitFileEntry {
                        path: path.clone(),
                        name: name.clone(),
                        dir: dir.clone(),
                        status: map_xy_status(x).to_string(),
                        staged: true,
                        untracked: false,
                    });
                }
                if y != '.' {
                    if y == 'M' && parts[2] == "N..." && parts[4] == parts[5] {
                        phantom_candidates.push(path.clone());
                    }
                    unstaged.push(GitFileEntry {
                        path,
                        name,
                        dir,
                        status: map_xy_status(y).to_string(),
                        staged: false,
                        untracked: false,
                    });
                }
            }
        } else if rec.starts_with("2 ") {
            // 2 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <X><score> <path>\0<origPath>
            let parts: Vec<&str> = rec.splitn(10, ' ').collect();
            if i < records.len() {
                i += 1; // skip origPath
            }
            if parts.len() == 10 {
                let xy: Vec<char> = parts[1].chars().collect();
                let x = xy.first().copied().unwrap_or('.');
                let y = xy.get(1).copied().unwrap_or('.');
                let path = parts[9].replace('\\', "/");
                let (name, dir) = split_name_dir(&path);
                if x != '.' {
                    staged.push(GitFileEntry {
                        path: path.clone(),
                        name: name.clone(),
                        dir: dir.clone(),
                        status: map_xy_status(x).to_string(),
                        staged: true,
                        untracked: false,
                    });
                }
                if y != '.' {
                    if y == 'M' && parts[2] == "N..." && parts[4] == parts[5] {
                        phantom_candidates.push(path.clone());
                    }
                    unstaged.push(GitFileEntry {
                        path,
                        name,
                        dir,
                        status: map_xy_status(y).to_string(),
                        staged: false,
                        untracked: false,
                    });
                }
            }
        } else if rec.starts_with("u ") {
            let parts: Vec<&str> = rec.splitn(11, ' ').collect();
            if parts.len() == 11 {
                let path = parts[10].replace('\\', "/");
                let (name, dir) = split_name_dir(&path);
                conflicts.push(path.clone());
                unstaged.push(GitFileEntry {
                    path,
                    name,
                    dir,
                    status: "C".to_string(),
                    staged: false,
                    untracked: false,
                });
            }
        } else if let Some(path_raw) = rec.strip_prefix("? ") {
            let path = path_raw.replace('\\', "/");
            let (name, dir) = split_name_dir(&path);
            unstaged.push(GitFileEntry {
                path,
                name,
                dir,
                status: "A".to_string(),
                staged: false,
                untracked: true,
            });
        }
    }

    (
        GitStatusPayload {
            is_repo: true,
            branch,
            ahead,
            behind,
            staged,
            unstaged,
            operation_state: "none".to_string(),
            conflicts,
        },
        phantom_candidates,
    )
}

pub(crate) fn parse_nul_paths(bytes: &[u8]) -> HashSet<String> {
    String::from_utf8_lossy(bytes)
        .split('\0')
        .filter(|s| !s.is_empty())
        .map(|s| s.replace('\\', "/"))
        .collect()
}

pub(crate) fn filter_phantom_unstaged(
    payload: &mut GitStatusPayload,
    candidates: &[String],
    real_diff_paths: &HashSet<String>,
) {
    if candidates.is_empty() {
        return;
    }
    let candidate_set: HashSet<&str> = candidates.iter().map(String::as_str).collect();
    payload.unstaged.retain(|entry| {
        if entry.untracked || entry.status != "M" {
            return true;
        }
        if candidate_set.contains(entry.path.as_str()) {
            return real_diff_paths.contains(entry.path.as_str());
        }
        true
    });
}

async fn list_real_unstaged_diff_paths(
    root: &str,
    candidates: &[String],
) -> Result<HashSet<String>, String> {
    let total_bytes: usize = candidates.iter().map(String::len).sum();
    let use_pathspecs =
        candidates.len() <= MAX_DIFF_PATHSPEC_COUNT && total_bytes <= MAX_DIFF_PATHSPEC_BYTES;

    if !use_pathspecs {
        // Skip the expensive full-worktree `git diff` scan when core.autocrlf
        // is disabled/unset (the common case when renaming/editing thousands of files).
        if let Ok(cfg_bytes) = run_git(
            root,
            &["config", "--get", "--default", "false", "core.autocrlf"],
        )
        .await
        {
            let val = String::from_utf8_lossy(&cfg_bytes)
                .trim()
                .to_ascii_lowercase();
            if val != "true" && val != "input" {
                return Ok(candidates.iter().cloned().collect());
            }
        }
    }

    let mut args: Vec<&str> = vec![
        "--no-optional-locks",
        "--literal-pathspecs",
        "diff",
        "--no-ext-diff",
        "--no-textconv",
        "--no-renames",
        "--ignore-submodules=none",
        "--name-only",
        "-z",
    ];
    if use_pathspecs {
        args.push("--");
        for p in candidates {
            args.push(p.as_str());
        }
    }
    let diff_bytes = run_git(root, &args).await?;
    Ok(parse_nul_paths(&diff_bytes))
}

pub fn parse_git_log_records(raw: &str) -> Vec<CommitEntry> {
    let mut commits = Vec::new();
    for rec in raw.split('\x1e') {
        let trimmed = rec.trim();
        if trimmed.is_empty() {
            continue;
        }
        let cols: Vec<&str> = trimmed.split('\x1f').collect();
        if cols.len() >= 5 {
            let refs = cols
                .get(5)
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let email = cols
                .get(6)
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let timestamp = cols
                .get(7)
                .and_then(|s| s.trim().parse::<i64>().ok());
            let body = cols
                .get(8)
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let parents = cols
                .get(9)
                .map(|s| {
                    s.split_whitespace()
                        .map(|p| p.trim().to_string())
                        .filter(|p| !p.is_empty())
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            commits.push(CommitEntry {
                hash: cols[0].trim().to_string(),
                short_hash: cols[1].trim().to_string(),
                author: cols[2].trim().to_string(),
                email,
                date: cols[3].trim().to_string(),
                timestamp,
                message: cols[4].trim().to_string(),
                body,
                refs,
                parents,
            });
        }
    }
    commits
}

pub(crate) fn is_image_rel(rel: &str) -> bool {
    let lower = rel.to_ascii_lowercase();
    lower.ends_with(".png")
        || lower.ends_with(".jpg")
        || lower.ends_with(".jpeg")
        || lower.ends_with(".webp")
        || lower.ends_with(".gif")
        || lower.ends_with(".svg")
        || lower.ends_with(".bmp")
}

pub(crate) fn mime_for_rel(rel: &str) -> &'static str {
    let lower = rel.to_ascii_lowercase();
    if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else if lower.ends_with(".gif") {
        "image/gif"
    } else if lower.ends_with(".svg") {
        "image/svg+xml"
    } else {
        "image/png"
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_init(root: String) -> Result<(), String> {
    run_git(&root, &["init"]).await?;
    Ok(())
}

async fn detect_operation_state(root: &str) -> String {
    // Fast path: standard repo where `.git` is a directory (avoids spawning `git rev-parse`).
    let dot_git = Path::new(root).join(".git");
    let git_dir = if dot_git.is_dir() {
        dot_git
    } else {
        let git_dir_raw = match run_git(root, &["rev-parse", "--git-dir"]).await {
            Ok(bytes) => String::from_utf8_lossy(&bytes).trim().to_string(),
            Err(_) => return "none".to_string(),
        };
        if git_dir_raw.is_empty() {
            return "none".to_string();
        }
        let p = PathBuf::from(&git_dir_raw);
        if p.is_absolute() {
            p
        } else {
            Path::new(root).join(p)
        }
    };
    if git_dir.join("rebase-merge").exists() || git_dir.join("rebase-apply").exists() {
        "rebasing".to_string()
    } else if git_dir.join("MERGE_HEAD").exists() {
        "merging".to_string()
    } else if git_dir.join("CHERRY_PICK_HEAD").exists() {
        "cherry-picking".to_string()
    } else if git_dir.join("REVERT_HEAD").exists() {
        "reverting".to_string()
    } else {
        "none".to_string()
    }
}

async fn list_unmerged_files(root: &str) -> Vec<String> {
    let Ok(bytes) = run_git(root, &["diff", "--name-only", "--diff-filter=U"]).await else {
        return Vec::new();
    };
    String::from_utf8_lossy(&bytes)
        .lines()
        .map(|l| l.trim().replace('\\', "/"))
        .filter(|l| !l.is_empty())
        .collect()
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_status(root: String) -> Result<GitStatusPayload, String> {
    let bytes = match run_git(
        &root,
        &[
            "--no-optional-locks",
            "status",
            "--porcelain=v2",
            "--branch",
            "--untracked-files=all",
            "-z",
        ],
    )
    .await
    {
        Ok(b) => b,
        Err(err) => {
            // Locale-independent non-repo classification: only pay the extra
            // `rev-parse` spawn when `git status` actually fails.
            let is_work_tree = matches!(
                run_git(&root, &["rev-parse", "--is-inside-work-tree"]).await,
                Ok(out) if String::from_utf8_lossy(&out).trim() == "true"
            );
            if !is_work_tree {
                return Ok(GitStatusPayload {
                    is_repo: false,
                    branch: String::new(),
                    ahead: 0,
                    behind: 0,
                    staged: vec![],
                    unstaged: vec![],
                    operation_state: "none".to_string(),
                    conflicts: vec![],
                });
            }
            return Err(err);
        }
    };
    let (mut payload, phantom_candidates) = parse_porcelain_v2_z_with_candidates(&bytes);
    if !phantom_candidates.is_empty() {
        if let Ok(real_diff_paths) =
            list_real_unstaged_diff_paths(&root, &phantom_candidates).await
        {
            filter_phantom_unstaged(&mut payload, &phantom_candidates, &real_diff_paths);
        }
    }
    payload.operation_state = detect_operation_state(&root).await;
    Ok(payload)
}

pub(crate) fn join_rel_path(root: &str, rel_path: &str) -> PathBuf {
    let mut full = PathBuf::from(root);
    for seg in rel_path.replace('\\', "/").split('/') {
        if !seg.is_empty() {
            full.push(seg);
        }
    }
    full
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_diff_content(
    root: String,
    rel_path: String,
    staged: bool,
    commit_hash: Option<String>,
) -> Result<GitDiffPayload, String> {
    let norm_rel = rel_path.replace('\\', "/");
    let is_image = is_image_rel(&norm_rel);

    let (old_bytes, new_bytes) = if let Some(hash) = commit_hash {
        let clean_hash = hash.trim();
        if clean_hash.is_empty() || clean_hash.starts_with('-') {
            return Err("无效的提交哈希".to_string());
        }
        let old_spec = format!("{clean_hash}^:{norm_rel}");
        let new_spec = format!("{clean_hash}:{norm_rel}");
        let old_b = run_git(&root, &["show", &old_spec]).await.unwrap_or_default();
        let new_b = run_git(&root, &["show", &new_spec]).await.unwrap_or_default();
        (old_b, new_b)
    } else if staged {
        let old_spec = format!("HEAD:{norm_rel}");
        let new_spec = format!(":{norm_rel}");
        let old_b = run_git(&root, &["show", &old_spec]).await.unwrap_or_default();
        let new_b = run_git(&root, &["show", &new_spec]).await.unwrap_or_default();
        (old_b, new_b)
    } else {
        // Unstaged: index (:path) vs working tree (or empty if untracked)
        let full_path = join_rel_path(&root, &norm_rel);
        if !is_image {
            if let Ok(meta) = fs::metadata(&full_path) {
                if meta.len() as usize > MAX_DIFF_TEXT_BYTES {
                    return Ok(GitDiffPayload {
                        path: norm_rel,
                        status: "M".to_string(),
                        is_image: false,
                        is_large: true,
                        old_text: String::new(),
                        new_text: String::new(),
                        old_image_url: None,
                        new_image_url: None,
                        old_size: None,
                        new_size: Some(meta.len()),
                        old_dimensions: None,
                        new_dimensions: None,
                    });
                }
            }
        }
        let index_b = run_git(&root, &["show", &format!(":{norm_rel}")])
            .await
            .unwrap_or_default();
        let work_b = fs::read(&full_path).unwrap_or_default();
        (index_b, work_b)
    };

    let status = if old_bytes.is_empty() && !new_bytes.is_empty() {
        "A"
    } else if !old_bytes.is_empty() && new_bytes.is_empty() {
        "D"
    } else {
        "M"
    }
    .to_string();

    if is_image {
        let mime = mime_for_rel(&norm_rel);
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
        let ext_label = norm_rel
            .rsplit('.')
            .next()
            .unwrap_or("IMG")
            .to_ascii_uppercase();
        return Ok(GitDiffPayload {
            path: norm_rel,
            status,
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
        return Ok(GitDiffPayload {
            path: norm_rel,
            status,
            is_image: false,
            is_large: true,
            old_text: String::new(),
            new_text: String::new(),
            old_image_url: None,
            new_image_url: None,
            old_size: Some(old_bytes.len() as u64),
            new_size: Some(new_bytes.len() as u64),
            old_dimensions: None,
            new_dimensions: None,
        });
    }

    Ok(GitDiffPayload {
        path: norm_rel,
        status,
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

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_stage(root: String, paths: Vec<String>) -> Result<(), String> {
    if paths.is_empty() {
        return Ok(());
    }
    run_git_chunked(&root, &["add", "--"], &paths).await
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_unstage(root: String, paths: Vec<String>) -> Result<(), String> {
    if paths.is_empty() {
        return Ok(());
    }
    // Check HEAD once so unborn repos go straight to `git rm --cached` per chunk.
    let has_head = run_git(&root, &["rev-parse", "--verify", "HEAD"])
        .await
        .is_ok();
    if has_head {
        run_git_chunked(&root, &["reset", "HEAD", "--"], &paths).await
    } else {
        run_git_chunked(&root, &["rm", "--cached", "--"], &paths).await
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_rollback(
    root: String,
    paths: Vec<String>,
    untracked_paths: Vec<String>,
) -> Result<(), String> {
    if !paths.is_empty() {
        run_git_chunked(&root, &["checkout", "--"], &paths).await?;
    }
    for u in untracked_paths {
        if !is_safe_relative_subpath(&u) {
            return Err(format!("拒绝越界路径还原: {u}"));
        }
        let full = join_rel_path(&root, &u);
        if full.exists() {
            // `trash` is desktop-only; mobile deletes outright.
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            trash::delete(&full).map_err(|e| format!("还原未跟踪文件失败: {e}"))?;
            #[cfg(any(target_os = "android", target_os = "ios"))]
            {
                if full.is_dir() {
                    fs::remove_dir_all(&full)
                        .map_err(|e| format!("还原未跟踪目录失败: {e}"))?;
                } else {
                    fs::remove_file(&full).map_err(|e| format!("还原未跟踪文件失败: {e}"))?;
                }
            }
        }
    }
    Ok(())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_commit(root: String, message: String, amend: bool) -> Result<String, String> {
    if message.trim().is_empty() {
        return Err("提交信息不能为空".to_string());
    }
    let mut args = vec!["commit", "-m", message.as_str()];
    if amend {
        args.push("--amend");
    }
    run_git_with_identity(&root, &args).await?;
    let hash_bytes = run_git(&root, &["rev-parse", "--short", "HEAD"]).await?;
    Ok(String::from_utf8_lossy(&hash_bytes).trim().to_string())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_last_commit_message(root: String) -> Result<String, String> {
    match run_git(&root, &["log", "-1", "--pretty=%B"]).await {
        Ok(out) => Ok(String::from_utf8_lossy(&out).trim().to_string()),
        Err(_) => Ok(String::new()),
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_log(
    root: String,
    skip: usize,
    limit: usize,
    filter: Option<String>,
    branch: Option<String>,
) -> Result<Vec<CommitEntry>, String> {
    let skip_str = format!("--skip={skip}");
    let limit_str = format!("--max-count={limit}");
    let mut args = vec![
        "log",
        "--abbrev=8",
        skip_str.as_str(),
        limit_str.as_str(),
        "--pretty=format:%H%x1f%h%x1f%an%x1f%ar%x1f%s%x1f%D%x1f%ae%x1f%at%x1f%b%x1f%P%x1e",
    ];
    let branch_ref = branch
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.starts_with('-'));
    if let Some(b) = branch_ref {
        args.push(b);
    } else {
        // Match IntelliJ IDEA: walk local branches, remote branches, tags, and HEAD,
        // excluding internal refs like `refs/original/*` (filter-branch backups) and `refs/stash`.
        args.push("--branches");
        args.push("--remotes");
        args.push("--tags");
        if run_git(&root, &["rev-parse", "--verify", "-q", "HEAD"])
            .await
            .is_ok()
        {
            args.push("HEAD");
        }
    }
    let grep_arg;
    if let Some(f) = filter.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        grep_arg = format!("--grep={f}");
        args.push("--fixed-strings");
        args.push("--regexp-ignore-case");
        args.push(grep_arg.as_str());
    }

    match run_git(&root, &args).await {
        Ok(bytes) => {
            let text = String::from_utf8_lossy(&bytes);
            Ok(parse_git_log_records(&text))
        }
        // No repository / no commits yet means "empty history", which is not an
        // error the UI should report. Anything else must reach the Log view
        // instead of looking like a repository without commits.
        Err(err) if is_empty_history_error(&err) => Ok(vec![]),
        Err(err) => Err(err),
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_commit_files(root: String, hash: String) -> Result<Vec<CommitFileEntry>, String> {
    let clean_hash = hash.trim();
    if clean_hash.is_empty() || clean_hash.starts_with('-') {
        return Err("无效的提交哈希".to_string());
    }
    let bytes = run_git(
        &root,
        &[
            "show",
            "-m",
            "--first-parent",
            "--name-status",
            "--format=",
            "-z",
            clean_hash,
            "--",
        ],
    )
    .await?;
    let raw = String::from_utf8_lossy(&bytes);
    let parts: Vec<&str> = raw.split('\0').filter(|s| !s.is_empty()).collect();
    let mut files = Vec::new();
    let mut i = 0;
    while i + 1 < parts.len() {
        let status_raw = parts[i].trim();
        let status_char = status_raw.chars().next().unwrap_or('M');
        if status_char == 'R' || status_char == 'C' {
            // R100\0old\0new
            if i + 2 < parts.len() {
                let path = parts[i + 2].replace('\\', "/");
                let (name, dir) = split_name_dir(&path);
                files.push(CommitFileEntry {
                    path,
                    name,
                    dir,
                    status: "R".to_string(),
                });
                i += 3;
                continue;
            }
        }
        let path = parts[i + 1].replace('\\', "/");
        let (name, dir) = split_name_dir(&path);
        files.push(CommitFileEntry {
            path,
            name,
            dir,
            status: map_xy_status(status_char).to_string(),
        });
        i += 2;
    }
    Ok(files)
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_commit_branches(root: String, hash: String) -> Result<Vec<String>, String> {
    let clean_hash = hash.trim();
    if clean_hash.is_empty() || clean_hash.starts_with('-') {
        return Err("无效的提交哈希".to_string());
    }
    let bytes = run_git(
        &root,
        &[
            "branch",
            "-a",
            "--contains",
            clean_hash,
            "--format=%(HEAD)%1f%(refname)%1f%(refname:short)%1f%(symref)",
        ],
    )
    .await
    .unwrap_or_default();
    let raw = String::from_utf8_lossy(&bytes);
    let mut branches = Vec::new();
    let mut has_head = false;
    for line in raw.lines() {
        let cols: Vec<&str> = line.split('\x1f').collect();
        if cols.len() >= 3 {
            let head = cols[0].trim();
            let refname = cols[1].trim();
            let name = cols[2].trim();
            let symref = cols.get(3).map(|s| s.trim()).unwrap_or("");
            if name.is_empty()
                || refname.ends_with("/HEAD")
                || !symref.is_empty()
                || name.ends_with("/HEAD")
                || name.starts_with("(HEAD detached")
            {
                continue;
            }
            if head == "*" {
                has_head = true;
            }
            branches.push(name.to_string());
        }
    }
    if has_head {
        branches.insert(0, "HEAD".to_string());
    }
    Ok(branches)
}

pub fn parse_upstream_track(track: &str) -> (u32, u32) {
    let mut ahead = 0u32;
    let mut behind = 0u32;
    for part in track.split(',') {
        let trimmed = part.trim();
        if let Some(n) = trimmed.strip_prefix("ahead ") {
            ahead = n.trim().parse().unwrap_or(0);
        } else if let Some(n) = trimmed.strip_prefix("behind ") {
            behind = n.trim().parse().unwrap_or(0);
        }
    }
    (ahead, behind)
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_branches(root: String) -> Result<Vec<BranchInfo>, String> {
    let bytes = run_git(
        &root,
        &[
            "branch",
            "-a",
            "--format=%(HEAD)%1f%(refname)%1f%(refname:short)%1f%(upstream:track,nobracket)%1f%(symref)",
        ],
    )
    .await
    .unwrap_or_default();
    let raw = String::from_utf8_lossy(&bytes);
    let mut list = Vec::new();
    for line in raw.lines() {
        let cols: Vec<&str> = line.split('\x1f').collect();
        if cols.len() >= 3 {
            let head = cols[0].trim();
            let refname = cols[1].trim();
            let clean = cols[2].trim();
            let symref = cols.get(4).map(|s| s.trim()).unwrap_or("");
            if clean.is_empty()
                || refname.ends_with("/HEAD")
                || !symref.is_empty()
                || clean.ends_with("/HEAD")
                || clean.starts_with("(HEAD detached")
            {
                continue;
            }
            let remote = refname.starts_with("refs/remotes/");
            let (ahead, behind) = cols
                .get(3)
                .map(|t| parse_upstream_track(t))
                .unwrap_or((0, 0));
            list.push(BranchInfo {
                name: clean.to_string(),
                current: head == "*",
                remote,
                ahead,
                behind,
            });
        }
    }
    // Empty repo (unborn HEAD): surface the initial branch name cleanly
    if list.is_empty() {
        if let Ok(sym) = run_git(&root, &["symbolic-ref", "--short", "HEAD"]).await {
            let name = String::from_utf8_lossy(&sym).trim().to_string();
            if !name.is_empty() {
                list.push(BranchInfo {
                    name,
                    current: true,
                    remote: false,
                    ahead: 0,
                    behind: 0,
                });
            }
        }
    }
    Ok(list)
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_tags(root: String) -> Result<Vec<String>, String> {
    let bytes = run_git(&root, &["tag", "--sort=-creatordate"])
        .await
        .unwrap_or_default();
    let raw = String::from_utf8_lossy(&bytes);
    let tags = raw
        .lines()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect();
    Ok(tags)
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_checkout(root: String, branch: String) -> Result<(), String> {
    let clean = branch.trim().strip_prefix("origin/").unwrap_or(branch.trim());
    if clean.is_empty() || clean.starts_with('-') {
        return Err("无效的分支名称".to_string());
    }
    run_git(&root, &["checkout", clean]).await?;
    Ok(())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_create_branch(
    root: String,
    name: String,
    start_point: Option<String>,
    checkout: Option<bool>,
) -> Result<(), String> {
    let clean = name.trim();
    if clean.is_empty() || clean.starts_with('-') {
        return Err("无效的分支名称".to_string());
    }
    let sp = start_point
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if let Some(target) = sp {
        if target.starts_with('-') {
            return Err("无效的起点引用".to_string());
        }
    }

    let should_checkout = checkout.unwrap_or(true);
    let mut args: Vec<&str> = if should_checkout {
        vec!["checkout", "-b", clean]
    } else {
        vec!["branch", clean]
    };

    if let Some(target) = sp {
        // Avoid setting push upstream to e.g. origin/main when branching feat/foo from origin/main
        let same_remote_leaf = target
            .split_once('/')
            .map(|(_, leaf)| leaf == clean)
            .unwrap_or(false);
        if target.contains('/') && !same_remote_leaf {
            args.insert(args.len() - 1, "--no-track");
        }
        args.push(target);
    }

    run_git(&root, &args).await?;
    Ok(())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_delete_branch(
    root: String,
    name: String,
    remote: bool,
    force: bool,
    delete_remote: bool,
) -> Result<(), String> {
    let clean = name.trim();
    if clean.is_empty() || clean.starts_with('-') || clean.chars().any(char::is_whitespace) {
        return Err("无效的分支名称".to_string());
    }

    if remote {
        let Some((remote_name, remote_branch)) = clean.split_once('/') else {
            return Err("无效的远程分支名称".to_string());
        };
        if remote_name.is_empty()
            || remote_branch.is_empty()
            || remote_branch.starts_with('-')
            || remote_branch == "HEAD"
        {
            return Err("无效的远程分支名称".to_string());
        }
        run_git_net(
            &root,
            Some(remote_name),
            &["push", remote_name, "--delete", remote_branch],
        )
        .await?;
        return Ok(());
    }

    let flag = if force { "-D" } else { "-d" };
    run_git(&root, &["branch", flag, clean]).await?;

    if delete_remote {
        let remote_name = resolve_default_remote(&root)
            .await
            .unwrap_or_else(|| "origin".to_string());
        run_git_net(
            &root,
            Some(remote_name.as_str()),
            &["push", remote_name.as_str(), "--delete", clean],
        )
        .await?;
    }

    Ok(())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_merge(
    root: String,
    source: String,
    no_ff: Option<bool>,
    squash: Option<bool>,
    no_commit: Option<bool>,
    ff_only: Option<bool>,
) -> Result<GitOpOutcome, String> {
    let clean_source = source.trim();
    if clean_source.is_empty() || clean_source.starts_with('-') {
        return Err("无效的合并源分支".to_string());
    }
    let opt_no_ff = no_ff.unwrap_or(false);
    let opt_squash = squash.unwrap_or(false);
    let opt_no_commit = no_commit.unwrap_or(false);
    let opt_ff_only = ff_only.unwrap_or(false);

    if opt_ff_only && (opt_no_ff || opt_squash) {
        return Err("--ff-only 不能与 --no-ff 或 --squash 同时使用".to_string());
    }

    let mut args: Vec<&str> = vec!["merge"];
    if opt_no_ff {
        args.push("--no-ff");
    }
    if opt_squash {
        args.push("--squash");
    }
    if opt_no_commit {
        args.push("--no-commit");
    }
    if opt_ff_only {
        args.push("--ff-only");
    }
    args.push(clean_source);

    match run_git_non_interactive(&root, &args).await {
        Ok(out) => {
            let msg = String::from_utf8_lossy(&out).trim().to_string();
            let status = if msg.to_ascii_lowercase().contains("already up to date")
                || msg.to_ascii_lowercase().contains("already up-to-date")
            {
                "up_to_date"
            } else {
                "ok"
            };
            Ok(GitOpOutcome {
                status: status.to_string(),
                message: msg,
                conflicts: Vec::new(),
            })
        }
        Err(err) => {
            let state = detect_operation_state(&root).await;
            let conflicts = list_unmerged_files(&root).await;
            if state == "merging" || !conflicts.is_empty() {
                Ok(GitOpOutcome {
                    status: "conflict".to_string(),
                    message: err,
                    conflicts,
                })
            } else {
                Err(err)
            }
        }
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_merge_action(root: String, action: String) -> Result<GitOpOutcome, String> {
    let args: Vec<&str> = match action.as_str() {
        "abort" => vec!["merge", "--abort"],
        "continue" => vec!["merge", "--continue"],
        other => return Err(format!("不支持的 Merge 操作: {other}")),
    };

    match run_git_non_interactive(&root, &args).await {
        Ok(out) => Ok(GitOpOutcome {
            status: "ok".to_string(),
            message: String::from_utf8_lossy(&out).trim().to_string(),
            conflicts: Vec::new(),
        }),
        Err(err) => {
            if action == "continue" {
                let state = detect_operation_state(&root).await;
                let conflicts = list_unmerged_files(&root).await;
                if state == "merging" && !conflicts.is_empty() {
                    return Ok(GitOpOutcome {
                        status: "conflict".to_string(),
                        message: err,
                        conflicts,
                    });
                }
            }
            Err(err)
        }
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_rebase(
    root: String,
    onto: String,
    autostash: Option<bool>,
) -> Result<GitOpOutcome, String> {
    let clean_onto = onto.trim();
    if clean_onto.is_empty() || clean_onto.starts_with('-') {
        return Err("无效的 Rebase 目标分支".to_string());
    }

    let mut args: Vec<&str> = vec!["rebase"];
    if autostash.unwrap_or(false) {
        args.push("--autostash");
    }
    args.push(clean_onto);

    match run_git_non_interactive(&root, &args).await {
        Ok(out) => {
            let msg = String::from_utf8_lossy(&out).trim().to_string();
            let status = if msg.to_ascii_lowercase().contains("is up to date") {
                "up_to_date"
            } else {
                "ok"
            };
            Ok(GitOpOutcome {
                status: status.to_string(),
                message: msg,
                conflicts: Vec::new(),
            })
        }
        Err(err) => {
            let state = detect_operation_state(&root).await;
            let conflicts = list_unmerged_files(&root).await;
            if state == "rebasing" || !conflicts.is_empty() {
                Ok(GitOpOutcome {
                    status: "conflict".to_string(),
                    message: err,
                    conflicts,
                })
            } else {
                Err(err)
            }
        }
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_rebase_action(root: String, action: String) -> Result<GitOpOutcome, String> {
    let args: Vec<&str> = match action.as_str() {
        "continue" => vec!["rebase", "--continue"],
        "abort" => vec!["rebase", "--abort"],
        "skip" => vec!["rebase", "--skip"],
        other => return Err(format!("不支持的 Rebase 操作: {other}")),
    };

    match run_git_non_interactive(&root, &args).await {
        Ok(out) => Ok(GitOpOutcome {
            status: "ok".to_string(),
            message: String::from_utf8_lossy(&out).trim().to_string(),
            conflicts: Vec::new(),
        }),
        Err(err) => {
            if action == "continue" || action == "skip" {
                let state = detect_operation_state(&root).await;
                let conflicts = list_unmerged_files(&root).await;
                if state == "rebasing" || !conflicts.is_empty() {
                    return Ok(GitOpOutcome {
                        status: "conflict".to_string(),
                        message: err,
                        conflicts,
                    });
                }
            }
            Err(err)
        }
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_resolve_conflict(
    root: String,
    path: String,
    strategy: String,
) -> Result<(), String> {
    let norm = path.trim().replace('\\', "/");
    if norm.is_empty() || !is_safe_relative_subpath(&norm) {
        return Err("无效的文件路径".to_string());
    }
    let flag = match strategy.as_str() {
        "ours" => "--ours",
        "theirs" => "--theirs",
        other => return Err(format!("不支持的冲突解决策略: {other}")),
    };
    run_git(&root, &["checkout", flag, "--", &norm]).await?;
    run_git(&root, &["add", "--", &norm]).await?;
    Ok(())
}

async fn is_merge_commit(root: &str, hash: &str) -> bool {
    let Ok(bytes) = run_git(root, &["rev-list", "--parents", "-n", "1", hash]).await else {
        return false;
    };
    let line = String::from_utf8_lossy(&bytes);
    line.split_whitespace().count() > 2
}

async fn run_sequencer_op(
    root: &str,
    args: &[&str],
    conflict_state: &str,
) -> Result<GitOpOutcome, String> {
    match run_git_non_interactive(root, args).await {
        Ok(out) => Ok(GitOpOutcome {
            status: "ok".to_string(),
            message: String::from_utf8_lossy(&out).trim().to_string(),
            conflicts: Vec::new(),
        }),
        Err(err) => {
            let state = detect_operation_state(root).await;
            let conflicts = list_unmerged_files(root).await;
            if state == conflict_state || !conflicts.is_empty() {
                Ok(GitOpOutcome {
                    status: "conflict".to_string(),
                    message: err,
                    conflicts,
                })
            } else {
                Err(err)
            }
        }
    }
}

pub(crate) fn parse_stash_subject(subject: &str) -> (String, String) {
    let trimmed = subject.trim();
    for prefix in ["WIP on ", "On "] {
        if let Some(rest) = trimmed.strip_prefix(prefix) {
            if let Some((branch, msg)) = rest.split_once(": ") {
                return (branch.trim().to_string(), msg.trim().to_string());
            }
        }
    }
    (String::new(), trimmed.to_string())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_reset(root: String, target: String, mode: String) -> Result<(), String> {
    let clean_target = target.trim();
    if clean_target.is_empty() || clean_target.starts_with('-') || clean_target.chars().any(char::is_whitespace) {
        return Err("无效的 Reset 目标".to_string());
    }
    let flag = match mode.as_str() {
        "soft" => "--soft",
        "mixed" => "--mixed",
        "hard" => "--hard",
        other => return Err(format!("不支持的 Reset 模式: {other}")),
    };
    run_git(&root, &["reset", flag, clean_target]).await?;
    Ok(())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_cherry_pick(root: String, hash: String) -> Result<GitOpOutcome, String> {
    let clean_hash = hash.trim();
    if clean_hash.is_empty() || clean_hash.starts_with('-') || clean_hash.chars().any(char::is_whitespace) {
        return Err("无效的提交哈希".to_string());
    }
    let is_merge = is_merge_commit(&root, clean_hash).await;
    if is_merge {
        run_sequencer_op(&root, &["cherry-pick", "-m", "1", clean_hash], "cherry-picking").await
    } else {
        run_sequencer_op(&root, &["cherry-pick", clean_hash], "cherry-picking").await
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_cherry_pick_action(root: String, action: String) -> Result<GitOpOutcome, String> {
    match action.as_str() {
        "continue" => run_sequencer_op(&root, &["cherry-pick", "--continue"], "cherry-picking").await,
        "abort" => {
            let out = run_git_non_interactive(&root, &["cherry-pick", "--abort"]).await?;
            Ok(GitOpOutcome {
                status: "ok".to_string(),
                message: String::from_utf8_lossy(&out).trim().to_string(),
                conflicts: Vec::new(),
            })
        }
        other => Err(format!("不支持的 Cherry-Pick 操作: {other}")),
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_revert(root: String, hash: String) -> Result<GitOpOutcome, String> {
    let clean_hash = hash.trim();
    if clean_hash.is_empty() || clean_hash.starts_with('-') || clean_hash.chars().any(char::is_whitespace) {
        return Err("无效的提交哈希".to_string());
    }
    let is_merge = is_merge_commit(&root, clean_hash).await;
    if is_merge {
        run_sequencer_op(
            &root,
            &["revert", "--no-edit", "-m", "1", clean_hash],
            "reverting",
        )
        .await
    } else {
        run_sequencer_op(&root, &["revert", "--no-edit", clean_hash], "reverting").await
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_revert_action(root: String, action: String) -> Result<GitOpOutcome, String> {
    match action.as_str() {
        "continue" => run_sequencer_op(&root, &["revert", "--continue"], "reverting").await,
        "abort" => {
            let out = run_git_non_interactive(&root, &["revert", "--abort"]).await?;
            Ok(GitOpOutcome {
                status: "ok".to_string(),
                message: String::from_utf8_lossy(&out).trim().to_string(),
                conflicts: Vec::new(),
            })
        }
        other => Err(format!("不支持的 Revert 操作: {other}")),
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_stash_list(root: String) -> Result<Vec<GitStashEntry>, String> {
    let bytes = run_git(&root, &["stash", "list", "--format=%gd%x1f%gs%x1f%ar"]).await?;
    let raw = String::from_utf8_lossy(&bytes);
    let mut entries = Vec::new();
    for (fallback_idx, line) in raw.lines().enumerate() {
        if line.trim().is_empty() {
            continue;
        }
        let mut parts = line.splitn(3, '\x1f');
        let reference = parts.next().unwrap_or("").trim().to_string();
        let subject = parts.next().unwrap_or("").trim();
        let date = parts.next().unwrap_or("").trim().to_string();
        let index = reference
            .strip_prefix("stash@{")
            .and_then(|s| s.strip_suffix('}'))
            .and_then(|s| s.parse::<usize>().ok())
            .unwrap_or(fallback_idx);
        let (branch, message) = parse_stash_subject(subject);
        entries.push(GitStashEntry {
            index,
            reference: if reference.is_empty() {
                format!("stash@{{{index}}}")
            } else {
                reference
            },
            branch,
            message,
            date,
        });
    }
    Ok(entries)
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_stash_push(
    root: String,
    message: Option<String>,
    include_untracked: Option<bool>,
) -> Result<String, String> {
    let mut args: Vec<&str> = vec!["stash", "push"];
    if include_untracked.unwrap_or(true) {
        args.push("-u");
    }
    let clean_msg = message.as_deref().map(str::trim).unwrap_or("");
    if !clean_msg.is_empty() {
        args.push("-m");
        args.push(clean_msg);
    }
    let out = run_git_with_identity(&root, &args).await?;
    let text = String::from_utf8_lossy(&out).trim().to_string();
    if text.contains("No local changes to save") {
        return Err("没有可暂存的本地修改".to_string());
    }
    Ok(text)
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_stash_apply(
    root: String,
    index: usize,
    pop: bool,
) -> Result<GitOpOutcome, String> {
    let reference = format!("stash@{{{index}}}");
    let sub = if pop { "pop" } else { "apply" };
    match run_git_non_interactive(&root, &["stash", sub, &reference]).await {
        Ok(out) => Ok(GitOpOutcome {
            status: "ok".to_string(),
            message: String::from_utf8_lossy(&out).trim().to_string(),
            conflicts: Vec::new(),
        }),
        Err(err) => {
            let conflicts = list_unmerged_files(&root).await;
            if !conflicts.is_empty() {
                Ok(GitOpOutcome {
                    status: "conflict".to_string(),
                    message: err,
                    conflicts,
                })
            } else {
                Err(err)
            }
        }
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_stash_drop(root: String, index: usize) -> Result<(), String> {
    let reference = format!("stash@{{{index}}}");
    run_git(&root, &["stash", "drop", &reference]).await?;
    Ok(())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_remote_op(root: String, op: String) -> Result<String, String> {
    let remote = resolve_default_remote(&root).await;
    let remote = remote.as_deref();
    let out = match op.as_str() {
        "fetch" => run_git_net(&root, remote, &["fetch", "--all", "--prune"]).await?,
        "pull" => run_git_net(&root, remote, &["pull", "--prune"]).await?,
        "push" => run_git_net(&root, remote, &["push"]).await?,
        _ => return Err(format!("不支持的远程操作: {op}")),
    };
    Ok(String::from_utf8_lossy(&out).trim().to_string())
}

async fn resolve_default_remote(root: &str) -> Option<String> {
    if let Ok(up) = run_git(root, &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]).await {
        let up_str = String::from_utf8_lossy(&up).trim().to_string();
        if let Some((remote, _)) = up_str.split_once('/') {
            if !remote.is_empty() {
                return Some(remote.to_string());
            }
        }
    }
    let bytes = run_git(root, &["remote"]).await.unwrap_or_default();
    let raw = String::from_utf8_lossy(&bytes);
    let remotes: Vec<&str> = raw.lines().map(str::trim).filter(|s| !s.is_empty()).collect();
    if remotes.contains(&"origin") {
        Some("origin".to_string())
    } else {
        remotes.first().map(|s| (*s).to_string())
    }
}

async fn resolve_push_target(root: &str) -> (String, String, String, bool, bool) {
    let branch = match run_git(root, &["symbolic-ref", "--short", "HEAD"]).await {
        Ok(b) => String::from_utf8_lossy(&b).trim().to_string(),
        Err(_) => String::new(),
    };

    if let Ok(up) = run_git(root, &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]).await {
        let up_str = String::from_utf8_lossy(&up).trim().to_string();
        if let Some((remote, remote_branch)) = up_str.split_once('/') {
            if !remote.is_empty() && !remote_branch.is_empty() {
                return (
                    branch,
                    remote.to_string(),
                    remote_branch.to_string(),
                    true,
                    true,
                );
            }
        }
    }

    let remote = resolve_default_remote(root).await.unwrap_or_default();
    let has_remote = !remote.is_empty();
    let remote_branch = branch.clone();
    (branch, remote, remote_branch, false, has_remote)
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_create_tag(
    root: String,
    name: String,
    target: Option<String>,
    message: Option<String>,
    force: bool,
) -> Result<(), String> {
    let clean_name = name.trim();
    if clean_name.is_empty() || clean_name.starts_with('-') {
        return Err("无效的 Tag 名称".to_string());
    }
    let ref_check = format!("refs/tags/{clean_name}");
    run_git(&root, &["check-ref-format", ref_check.as_str()])
        .await
        .map_err(|_| format!("Tag 名称格式不合法: {clean_name}"))?;

    let clean_target = target
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if let Some(t) = clean_target {
        if t.starts_with('-') {
            return Err("无效的目标提交".to_string());
        }
    }

    let clean_msg = message
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let mut args: Vec<&str> = vec!["tag"];
    if force {
        args.push("-f");
    }
    if let Some(m) = clean_msg {
        args.push("-a");
        args.push("-m");
        args.push(m);
    }
    args.push(clean_name);
    if let Some(t) = clean_target {
        args.push(t);
    }

    if clean_msg.is_some() {
        run_git_with_identity(&root, &args).await?;
    } else {
        run_git(&root, &args).await?;
    }
    Ok(())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_delete_tag(
    root: String,
    name: String,
    delete_remote: bool,
    remote: Option<String>,
) -> Result<(), String> {
    let clean_name = name.trim();
    if clean_name.is_empty() || clean_name.starts_with('-') {
        return Err("无效的 Tag 名称".to_string());
    }
    run_git(&root, &["tag", "-d", clean_name]).await?;

    if delete_remote {
        let target_remote = match remote
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty() && !s.starts_with('-'))
        {
            Some(r) => r.to_string(),
            None => resolve_default_remote(&root)
                .await
                .ok_or_else(|| "当前仓库未配置远程仓库，无法删除远端 Tag".to_string())?,
        };
        let refspec = format!(":refs/tags/{clean_name}");
        run_git_net(&root, Some(target_remote.as_str()), &["push", target_remote.as_str(), refspec.as_str()]).await?;
    }
    Ok(())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_push_tag(
    root: String,
    name: String,
    remote: Option<String>,
) -> Result<String, String> {
    let clean_name = name.trim();
    if clean_name.is_empty() || clean_name.starts_with('-') {
        return Err("无效的 Tag 名称".to_string());
    }
    let target_remote = match remote
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.starts_with('-'))
    {
        Some(r) => r.to_string(),
        None => resolve_default_remote(&root)
            .await
            .ok_or_else(|| "当前仓库未配置远程仓库，无法推送 Tag".to_string())?,
    };
    let refspec = format!("refs/tags/{clean_name}");
    let out = run_git_net(
        &root,
        Some(target_remote.as_str()),
        &["push", target_remote.as_str(), refspec.as_str()],
    )
    .await?;
    Ok(String::from_utf8_lossy(&out).trim().to_string())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_push_preview(root: String) -> Result<GitPushPreview, String> {
    let (branch, remote, remote_branch, has_upstream, has_remote) = resolve_push_target(&root).await;

    let log_format = "--pretty=format:%H%x1f%h%x1f%an%x1f%ar%x1f%s%x1f%D%x1f%ae%x1f%at%x1f%b%x1e";
    let commits = if has_upstream {
        match run_git(&root, &["log", "@{u}..HEAD", "--max-count=200", log_format]).await {
            Ok(bytes) => parse_git_log_records(&String::from_utf8_lossy(&bytes)),
            Err(_) => vec![],
        }
    } else if has_remote && !branch.is_empty() {
        let remote_ref = format!("refs/remotes/{remote}/{branch}");
        let range = if run_git(&root, &["rev-parse", "--verify", remote_ref.as_str()])
            .await
            .is_ok()
        {
            format!("{remote}/{branch}..HEAD")
        } else {
            "HEAD".to_string()
        };
        match run_git(&root, &["log", range.as_str(), "--max-count=200", log_format]).await {
            Ok(bytes) => parse_git_log_records(&String::from_utf8_lossy(&bytes)),
            Err(_) => vec![],
        }
    } else {
        vec![]
    };

    let all_tags = git_tags(root.clone()).await.unwrap_or_default();
    let current_branch_tags = match run_git(&root, &["tag", "--merged", "HEAD", "--sort=-creatordate"]).await {
        Ok(bytes) => String::from_utf8_lossy(&bytes)
            .lines()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .collect(),
        Err(_) => vec![],
    };

    let display_branch = if branch.is_empty() {
        "HEAD".to_string()
    } else {
        branch
    };

    Ok(GitPushPreview {
        branch: display_branch,
        remote,
        remote_branch,
        has_upstream,
        has_remote,
        commits,
        all_tags,
        current_branch_tags,
    })
}

fn parse_ls_remote_tags(stdout: &str) -> Vec<String> {
    let mut tags: Vec<String> = Vec::new();
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    for line in stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Some(ref_part) = trimmed.split('\t').nth(1).or_else(|| trimmed.split_whitespace().nth(1)) else {
            continue;
        };
        let Some(tag_name) = ref_part.strip_prefix("refs/tags/") else {
            continue;
        };
        if tag_name.is_empty() || tag_name.ends_with("^{}") {
            continue;
        }
        if seen.insert(tag_name.to_string()) {
            tags.push(tag_name.to_string());
        }
    }
    tags
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_remote_tags(root: String, remote: Option<String>) -> Result<Vec<String>, String> {
    let remote_name = match remote.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(r) => r.to_string(),
        None => {
            let (_, resolved_remote, _, _, has_remote) = resolve_push_target(&root).await;
            if !has_remote {
                return Ok(vec![]);
            }
            resolved_remote
        }
    };

    let res = tokio::time::timeout(
        std::time::Duration::from_secs(8),
        run_git_net(
            &root,
            Some(remote_name.as_str()),
            &["ls-remote", "--tags", "--refs", remote_name.as_str()],
        ),
    )
    .await
    .map_err(|_| "查询远端 Tag 超时".to_string())??;

    Ok(parse_ls_remote_tags(&String::from_utf8_lossy(&res)))
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_push(root: String, push_tags: String, force: bool) -> Result<String, String> {
    let (branch, remote, _remote_branch, has_upstream, has_remote) = resolve_push_target(&root).await;
    if !has_remote {
        return Err("当前仓库尚未配置远程仓库 (remote)".to_string());
    }

    let mut outputs: Vec<String> = Vec::new();

    if !branch.is_empty() {
        let mut branch_args: Vec<&str> = vec!["push"];
        if force {
            branch_args.push("--force-with-lease");
        }
        if !has_upstream {
            branch_args.push("-u");
            branch_args.push(remote.as_str());
            branch_args.push(branch.as_str());
        }
        let out = run_git_net(&root, Some(remote.as_str()), &branch_args).await?;
        let text = String::from_utf8_lossy(&out).trim().to_string();
        if !text.is_empty() {
            outputs.push(text);
        }
    } else if push_tags == "none" {
        return Err("当前处于游离 HEAD 状态，无法直接推送分支".to_string());
    }

    match push_tags.as_str() {
        "all" => {
            let out = run_git_net(&root, Some(remote.as_str()), &["push", remote.as_str(), "--tags"]).await?;
            let text = String::from_utf8_lossy(&out).trim().to_string();
            if !text.is_empty() {
                outputs.push(text);
            }
        }
        "current" => {
            let bytes = run_git(&root, &["tag", "--merged", "HEAD"]).await.unwrap_or_default();
            let tag_refs: Vec<String> = String::from_utf8_lossy(&bytes)
                .lines()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|t| format!("refs/tags/{t}"))
                .collect();
            if !tag_refs.is_empty() {
                let mut tag_args: Vec<&str> = vec!["push", remote.as_str()];
                for r in &tag_refs {
                    tag_args.push(r.as_str());
                }
                let out = run_git_net(&root, Some(remote.as_str()), &tag_args).await?;
                let text = String::from_utf8_lossy(&out).trim().to_string();
                if !text.is_empty() {
                    outputs.push(text);
                }
            }
        }
        "none" => {}
        other => return Err(format!("不支持的 push_tags 模式: {other}")),
    }

    Ok(outputs.join("\n"))
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub async fn git_clone(
    url: String,
    target_dir: String,
    branch: Option<String>,
) -> Result<String, String> {
    git_clone_impl(url, target_dir, branch, None, None).await
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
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
    let _guard = crate::git_clone_progress::CloneJobGuard::new(cancel_state.inner(), clean_job.clone());
    let app_for_emit = app.clone();
    let job_for_emit = clean_job.clone();
    let emit = std::sync::Arc::new(move |event: crate::git_clone_progress::GitCloneProgressEvent| {
        let _ = app_for_emit.emit(crate::git_clone_progress::GIT_CLONE_PROGRESS_EVENT, event);
    });
    let _ = emit(crate::git_clone_progress::make_event(
        &job_for_emit,
        "connecting",
        None,
        None,
        None,
        None,
        "Connecting to remote…",
    ));
    let res = git_clone_impl(
        url,
        target_dir,
        branch,
        Some((clean_job.clone(), emit.clone())),
        Some(token),
    )
    .await;
    if res.is_ok() {
        let _ = emit(crate::git_clone_progress::make_event(
            &clean_job,
            "done",
            Some(100.0),
            None,
            None,
            None,
            "Done",
        ));
    }
    res
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub fn git_cancel_clone(
    cancel_state: tauri::State<'_, crate::git_clone_progress::GitCloneCancelState>,
    job_id: String,
) -> bool {
    cancel_state.cancel(job_id.trim())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
async fn git_clone_impl(
    url: String,
    target_dir: String,
    branch: Option<String>,
    progress: Option<(
        String,
        std::sync::Arc<dyn Fn(crate::git_clone_progress::GitCloneProgressEvent) + Send + Sync>,
    )>,
    cancel_token: Option<crate::git_clone_progress::CloneCancelToken>,
) -> Result<String, String> {
    use std::process::Stdio;
    use std::time::{Duration, Instant};
    use tokio::io::AsyncReadExt;

    let clean_url = url.trim();
    if clean_url.is_empty() {
        return Err("仓库地址不能为空".to_string());
    }
    let clean_target = target_dir.trim();
    if clean_target.is_empty() {
        return Err("目标目录不能为空".to_string());
    }

    let target_path = PathBuf::from(clean_target);
    let target_existed_before = target_path.exists();
    if target_existed_before {
        if target_path.is_file() {
            return Err(format!("目标路径已存在且为文件: {clean_target}"));
        }
        let mut entries = fs::read_dir(&target_path)
            .map_err(|e| format!("无法读取目标目录: {e}"))?;
        if entries.next().is_some() {
            return Err(format!("目标目录非空，无法克隆: {clean_target}"));
        }
    } else if let Some(parent) = target_path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("创建父目录失败: {e}"))?;
        }
    }

    let cleanup_partial = |path: &Path| {
        if !target_existed_before && path.exists() {
            let _ = fs::remove_dir_all(path);
        }
    };

    if cancel_token.as_ref().is_some_and(|t| t.is_cancelled()) {
        return Err("Clone cancelled.".to_string());
    }

    // Private HTTPS remotes need the token stored under 设置 → Git: `git clone`
    // runs non-interactively (GIT_TERMINAL_PROMPT=0), so the credentials are
    // passed as `http.<scope>.extraheader` config overrides. They go through the
    // environment, not the argument list, so the token never shows up in the
    // process command line — and `origin` is written with the clean URL because
    // the URL itself never carried a secret.
    let token = crate::git_credentials::resolve_credential_for_url(clean_url)
        .map(|(_, token)| token);
    let auth_env = auth_config_env(clean_url);

    let mut cmd = Command::new("git");
    cmd.env("GIT_TERMINAL_PROMPT", "0")
        // Git Credential Manager opens an interactive prompt on 401 even with
        // GIT_TERMINAL_PROMPT=0, which hangs a clone started from the UI.
        .env("GCM_INTERACTIVE", "never")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .arg("-c")
        .arg("core.quotepath=false")
        .arg("-c")
        .arg("credential.interactive=false");
    cmd.envs(auth_env);

    cmd.arg("clone").arg("--progress");

    if let Some(ref b) = branch {
        let trimmed_branch = b.trim();
        if !trimmed_branch.is_empty() {
            cmd.arg("--branch").arg(trimmed_branch);
        }
    }

    cmd.arg(clean_url)
        .arg(&target_path)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("无法执行 git clone: {e}"))?;

    let stdout_handle = child.stdout.take().map(|mut stdout| {
        tokio::spawn(async move {
            let mut buf = Vec::new();
            let mut chunk = [0u8; 4096];
            while let Ok(n) = stdout.read(&mut chunk).await {
                if n == 0 {
                    break;
                }
                if buf.len() < 16 * 1024 {
                    let take = n.min(16 * 1024 - buf.len());
                    buf.extend_from_slice(&chunk[..take]);
                }
            }
            buf
        })
    });

    let mut stderr_pipe = child.stderr.take();
    let mut stderr_pending = Vec::<u8>::new();
    let mut error_lines = Vec::<String>::new();
    let mut last_emit = Instant::now() - Duration::from_secs(1);
    let mut last_phase = String::new();
    let mut read_buf = [0u8; 2048];
    let mut cancelled = false;

    let mut process_line = |line_bytes: &[u8]| {
        let line = String::from_utf8_lossy(line_bytes).trim().to_string();
        if line.is_empty() {
            return;
        }
        if let Some(ev) = crate::git_clone_progress::parse_cli_progress_line(
            progress.as_ref().map(|(id, _)| id.as_str()).unwrap_or(""),
            &line,
        ) {
            if let Some((_, ref emit)) = progress {
                let is_done_step = line.contains("done.") || line.contains("100%");
                let phase_changed = ev.phase != last_phase;
                if phase_changed || is_done_step || last_emit.elapsed() >= Duration::from_millis(80)
                {
                    last_phase = ev.phase.clone();
                    last_emit = Instant::now();
                    emit(ev);
                }
            }
        } else if error_lines.len() < 64 {
            error_lines.push(line);
        }
    };

    loop {
        if cancel_token.as_ref().is_some_and(|t| t.is_cancelled()) {
            cancelled = true;
            break;
        }
        let Some(ref mut stderr) = stderr_pipe else {
            break;
        };
        let read_res = if let Some(ref ct) = cancel_token {
            tokio::select! {
                _ = ct.cancelled() => {
                    cancelled = true;
                    break;
                }
                r = stderr.read(&mut read_buf) => r,
            }
        } else {
            stderr.read(&mut read_buf).await
        };

        match read_res {
            Ok(0) => break,
            Ok(n) => {
                for &b in &read_buf[..n] {
                    if b == b'\r' || b == b'\n' {
                        if !stderr_pending.is_empty() {
                            let line = std::mem::take(&mut stderr_pending);
                            process_line(&line);
                        }
                    } else if stderr_pending.len() < 4096 {
                        stderr_pending.push(b);
                    }
                }
            }
            Err(_) => break,
        }
    }

    if !stderr_pending.is_empty() {
        let line = std::mem::take(&mut stderr_pending);
        process_line(&line);
    }

    if cancelled {
        let _ = child.kill().await;
        let _ = child.wait().await;
        if let Some(h) = stdout_handle {
            h.abort();
        }
        cleanup_partial(&target_path);
        return Err("Clone cancelled.".to_string());
    }

    let status = if let Some(ref ct) = cancel_token {
        tokio::select! {
            _ = ct.cancelled() => {
                let _ = child.kill().await;
                let _ = child.wait().await;
                if let Some(h) = stdout_handle {
                    h.abort();
                }
                cleanup_partial(&target_path);
                return Err("Clone cancelled.".to_string());
            }
            s = child.wait() => s.map_err(|e| {
                cleanup_partial(&target_path);
                format!("无法等待 git clone 退出: {e}")
            })?,
        }
    } else {
        child.wait().await.map_err(|e| {
            cleanup_partial(&target_path);
            format!("无法等待 git clone 退出: {e}")
        })?
    };

    let stdout_bytes = match stdout_handle {
        Some(h) => h.await.unwrap_or_default(),
        None => Vec::new(),
    };

    if !status.success() {
        cleanup_partial(&target_path);
        let stderr = error_lines.join("\n").trim().to_string();
        let stdout = String::from_utf8_lossy(&stdout_bytes).trim().to_string();
        let msg = if !stderr.is_empty() { stderr } else { stdout };
        let msg = match token.as_deref() {
            Some(token) => crate::git_credentials::redact_secret(&msg, token),
            None => msg,
        };
        let mut failure = if msg.is_empty() {
            format!("git clone 失败 (退出码 {:?})", status.code())
        } else {
            msg
        };
        if looks_like_auth_failure(&failure) {
            match crate::git_credentials::missing_credential_hint(clean_url) {
                Some(hint) => {
                    failure.push('\n');
                    failure.push_str(&hint);
                }
                None => failure.push_str(
                    "\nStored access token was rejected. Update the token in Settings → Git → Git Credentials.",
                ),
            }
        } else if let Some(hint) = crate::git_clone_progress::clone_error_hint(&failure) {
            failure.push('\n');
            failure.push_str(hint);
        }
        return Err(failure);
    }

    // `origin` was written from the clean URL: the token travelled through the
    // process environment, so `.git/config` never contained it.
    let resolved = fs::canonicalize(&target_path).unwrap_or(target_path);
    let raw = resolved.to_string_lossy().to_string();
    #[cfg(target_os = "windows")]
    let normalized = raw
        .strip_prefix(r"\\?\UNC\")
        .map(|s| format!(r"\\{s}"))
        .or_else(|| raw.strip_prefix(r"\\?\").map(|s| s.to_string()))
        .unwrap_or(raw);
    #[cfg(not(target_os = "windows"))]
    let normalized = raw;

    Ok(normalized)
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    fn make_temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("houxue-test-git-{label}-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn parses_porcelain_v2_z_chinese_and_dual_states() {
        let sample = concat!(
            "# branch.oid 123456\0",
            "# branch.head main\0",
            "# branch.upstream origin/main\0",
            "# branch.ab +2 -1\0",
            "1 MM N... 100644 100644 100644 abc def notes/02-微信文章.md\0",
            "1 .M N... 100644 100644 100644 abc def README.md\0",
            "? docs/新增草稿.md\0"
        );
        let parsed = parse_porcelain_v2_z(sample.as_bytes());
        assert_eq!(parsed.branch, "main");
        assert_eq!(parsed.ahead, 2);
        assert_eq!(parsed.behind, 1);
        assert_eq!(parsed.staged.len(), 1);
        assert_eq!(parsed.staged[0].path, "notes/02-微信文章.md");
        assert_eq!(parsed.staged[0].status, "M");
        assert_eq!(parsed.unstaged.len(), 3);
        assert!(parsed.unstaged[2].untracked);
        assert_eq!(parsed.unstaged[2].name, "新增草稿.md");
    }

    #[test]
    fn parses_git_log_records_cleanly() {
        let raw =
            "abc123\x1fabc\x1fAlice\x1f2 hours ago\x1ffeat: 支持中文 | 管道符\x1fHEAD -> main\x1falice@example.com\x1f1733400000\x1fDetail line 1\x1e";
        let list = parse_git_log_records(raw);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].short_hash, "abc");
        assert_eq!(list[0].message, "feat: 支持中文 | 管道符");
        assert_eq!(list[0].refs.as_deref(), Some("HEAD -> main"));
        assert_eq!(list[0].email.as_deref(), Some("alice@example.com"));
        assert_eq!(list[0].timestamp, Some(1733400000));
        assert_eq!(list[0].body.as_deref(), Some("Detail line 1"));
    }

    #[tokio::test]
    async fn handles_non_git_directory_without_errors() {
        let dir = make_temp_dir("nonrepo");
        let root = dir.to_string_lossy().to_string();

        let status = git_status(root.clone()).await.unwrap();
        assert!(!status.is_repo);
        assert!(status.staged.is_empty());
        assert!(status.unstaged.is_empty());

        let log = git_log(root.clone(), 0, 50, None, None).await.unwrap();
        assert!(log.is_empty());

        let branches = git_branches(root.clone()).await.unwrap();
        assert!(branches.is_empty());

        let tags = git_tags(root.clone()).await.unwrap();
        assert!(tags.is_empty());

        let last_msg = git_last_commit_message(root).await.unwrap();
        assert!(last_msg.is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn handles_empty_repo_quotepath_and_large_binary_diff_guards() {
        let dir = make_temp_dir("empty-and-unicode");
        let root = dir.to_string_lossy().to_string();

        git_init(root.clone()).await.unwrap();
        run_git(&root, &["config", "user.name", "Houxue Tester"])
            .await
            .unwrap();
        run_git(&root, &["config", "user.email", "tester@houxue.local"])
            .await
            .unwrap();

        // Empty repo: status, log, branches, last commit message must all succeed
        let status0 = git_status(root.clone()).await.unwrap();
        assert!(status0.is_repo);
        assert!(!status0.branch.is_empty());
        assert!(git_log(root.clone(), 0, 50, None, None).await.unwrap().is_empty());
        assert!(!git_branches(root.clone()).await.unwrap().is_empty());
        assert!(git_last_commit_message(root.clone()).await.unwrap().is_empty());

        // Chinese filename with spaces (tests -c core.quotepath=false)
        let rel = "中文 目录/测试 笔记.md";
        fs::create_dir_all(dir.join("中文 目录")).unwrap();
        fs::write(dir.join("中文 目录").join("测试 笔记.md"), "# 标题\n内容\n").unwrap();

        let status1 = git_status(root.clone()).await.unwrap();
        assert_eq!(status1.unstaged.len(), 1);
        assert_eq!(status1.unstaged[0].path, rel);

        // Stage & unstage on empty repo (unstage falls back to git rm --cached)
        git_stage(root.clone(), vec![rel.to_string()]).await.unwrap();
        let diff_staged = git_diff_content(root.clone(), rel.to_string(), true, None)
            .await
            .unwrap();
        assert_eq!(diff_staged.status, "A");
        assert!(diff_staged.new_text.contains("# 标题"));

        git_unstage(root.clone(), vec![rel.to_string()]).await.unwrap();
        let status2 = git_status(root.clone()).await.unwrap();
        assert!(status2.staged.is_empty());
        assert_eq!(status2.unstaged.len(), 1);

        // Re-stage & commit, verify log with fixed-strings filter containing brackets
        git_stage(root.clone(), vec![rel.to_string()]).await.unwrap();
        let short_hash = git_commit(root.clone(), "[init] 初始提交".to_string(), false)
            .await
            .unwrap();
        assert!(!short_hash.is_empty());

        let filtered = git_log(root.clone(), 0, 50, Some("[init]".to_string()), None)
            .await
            .unwrap();
        assert_eq!(filtered.len(), 1);
        assert_eq!(filtered[0].message, "[init] 初始提交");

        // Verify branch filtering and tags
        run_git(&root, &["tag", "v0.1.0"]).await.unwrap();
        let tags = git_tags(root.clone()).await.unwrap();
        assert_eq!(tags, vec!["v0.1.0".to_string()]);

        let head_log = git_log(root.clone(), 0, 50, None, Some("HEAD".to_string()))
            .await
            .unwrap();
        assert_eq!(head_log.len(), 1);
        assert_eq!(parse_upstream_track("ahead 2, behind 1"), (2, 1));
        assert_eq!(parse_upstream_track("ahead 3"), (3, 0));
        assert_eq!(parse_upstream_track("gone"), (0, 0));

        let commit_files = git_commit_files(root.clone(), filtered[0].hash.clone())
            .await
            .unwrap();
        assert_eq!(commit_files.len(), 1);
        assert_eq!(commit_files[0].path, rel);

        let commit_branches = git_commit_branches(root.clone(), filtered[0].hash.clone())
            .await
            .unwrap();
        assert!(commit_branches.iter().any(|b| b == "HEAD"));
        assert_eq!(filtered[0].short_hash.len(), 8);

        // Simulate a remote tracking branch and its symbolic origin/HEAD ref:
        // Git shortens `refs/remotes/origin/HEAD` to `origin`, which must never appear as a branch.
        run_git(
            &root,
            &["update-ref", "refs/remotes/origin/main", &filtered[0].hash],
        )
        .await
        .unwrap();
        run_git(
            &root,
            &[
                "symbolic-ref",
                "refs/remotes/origin/HEAD",
                "refs/remotes/origin/main",
            ],
        )
        .await
        .unwrap();
        let branches_with_remote_head = git_branches(root.clone()).await.unwrap();
        assert!(branches_with_remote_head
            .iter()
            .any(|b| b.remote && b.name == "origin/main"));
        assert!(!branches_with_remote_head
            .iter()
            .any(|b| b.name == "origin" || b.name.ends_with("/HEAD")));

        let commit_branches_with_remote_head =
            git_commit_branches(root.clone(), filtered[0].hash.clone())
                .await
                .unwrap();
        assert!(commit_branches_with_remote_head
            .iter()
            .any(|b| b == "origin/main"));
        assert!(!commit_branches_with_remote_head
            .iter()
            .any(|b| b == "origin" || b.ends_with("/HEAD")));

        // Internal refs like `refs/original/*` (created by `git filter-branch`) must not pollute git_log.
        let tree_bytes = run_git(&root, &["rev-parse", "HEAD^{tree}"]).await.unwrap();
        let tree_oid = String::from_utf8_lossy(&tree_bytes).trim().to_string();
        let ghost_bytes = run_git(
            &root,
            &["commit-tree", &tree_oid, "-m", "ghost filter-branch backup"],
        )
        .await
        .unwrap();
        let ghost_oid = String::from_utf8_lossy(&ghost_bytes).trim().to_string();
        run_git(
            &root,
            &["update-ref", "refs/original/refs/heads/main", &ghost_oid],
        )
        .await
        .unwrap();
        let all_visible = git_log(root.clone(), 0, 50, None, None).await.unwrap();
        assert!(!all_visible.iter().any(|c| c.hash == ghost_oid));

        // Large file (>1MB) diff guard
        let big_path = dir.join("big.txt");
        fs::write(&big_path, vec![b'a'; MAX_DIFF_TEXT_BYTES + 256]).unwrap();
        let big_diff = git_diff_content(root.clone(), "big.txt".to_string(), false, None)
            .await
            .unwrap();
        assert!(big_diff.is_large);
        assert!(big_diff.new_text.is_empty());

        // Binary file diff guard
        let bin_path = dir.join("data.bin");
        fs::write(&bin_path, b"BIN\x00\x01\x02").unwrap();
        let bin_diff = git_diff_content(root.clone(), "data.bin".to_string(), false, None)
            .await
            .unwrap();
        assert!(bin_diff.is_large);
        assert!(bin_diff.new_text.is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn tag_crud_and_push_with_tags_against_bare_remote() {
        let local_dir = make_temp_dir("tag-local");
        let remote_dir = make_temp_dir("tag-remote");
        let local = local_dir.to_string_lossy().to_string();
        let remote = remote_dir.to_string_lossy().to_string();

        // Init bare remote & local repo
        run_git(&remote, &["init", "--bare"]).await.unwrap();
        git_init(local.clone()).await.unwrap();
        run_git(&local, &["config", "user.name", "Houxue Test"]).await.unwrap();
        run_git(&local, &["config", "user.email", "test@houxue.dev"]).await.unwrap();
        run_git(&local, &["remote", "add", "origin", remote.as_str()]).await.unwrap();

        // Commit 1 on default branch
        fs::write(local_dir.join("a.txt"), "hello\n").unwrap();
        git_stage(local.clone(), vec!["a.txt".to_string()]).await.unwrap();
        git_commit(local.clone(), "feat: initial".to_string(), false).await.unwrap();
        let log1 = git_log(local.clone(), 0, 10, None, None).await.unwrap();
        let c1_hash = log1[0].hash.clone();

        let default_branch = String::from_utf8_lossy(
            &run_git(&local, &["symbolic-ref", "--short", "HEAD"]).await.unwrap(),
        )
        .trim()
        .to_string();

        // Create a side branch with its own commit & tag (not merged into default branch)
        git_create_branch(local.clone(), "feature/side".to_string(), None, Some(true)).await.unwrap();
        fs::write(local_dir.join("side.txt"), "side\n").unwrap();
        git_stage(local.clone(), vec!["side.txt".to_string()]).await.unwrap();
        git_commit(local.clone(), "feat: side".to_string(), false).await.unwrap();
        git_create_tag(
            local.clone(),
            "v-side".to_string(),
            None,
            None,
            false,
        )
        .await
        .unwrap();

        // Switch back to default branch & add commit 2
        git_checkout(local.clone(), default_branch.clone()).await.unwrap();
        fs::write(local_dir.join("b.txt"), "world\n").unwrap();
        git_stage(local.clone(), vec!["b.txt".to_string()]).await.unwrap();
        git_commit(local.clone(), "feat: second".to_string(), false).await.unwrap();

        // Create lightweight tag on c1 and annotated tag on HEAD
        git_create_tag(
            local.clone(),
            "v1.0.0-light".to_string(),
            Some(c1_hash.clone()),
            None,
            false,
        )
        .await
        .unwrap();
        git_create_tag(
            local.clone(),
            "v1.0.0-ann".to_string(),
            None,
            Some("Release 1.0.0".to_string()),
            false,
        )
        .await
        .unwrap();

        // Duplicate tag without force must fail; with force must succeed
        assert!(
            git_create_tag(local.clone(), "v1.0.0-light".to_string(), None, None, false)
                .await
                .is_err()
        );
        git_create_tag(local.clone(), "v1.0.0-light".to_string(), None, None, true)
            .await
            .unwrap();

        // Invalid tag name must fail
        assert!(
            git_create_tag(local.clone(), "bad tag name".to_string(), None, None, false)
                .await
                .is_err()
        );

        // Push preview checks
        let preview = git_push_preview(local.clone()).await.unwrap();
        assert_eq!(preview.branch, default_branch);
        assert_eq!(preview.remote, "origin");
        assert!(preview.has_remote);
        assert!(!preview.has_upstream);
        assert_eq!(preview.commits.len(), 2);
        assert!(preview.all_tags.contains(&"v-side".to_string()));
        assert!(preview.all_tags.contains(&"v1.0.0-light".to_string()));
        assert!(preview.all_tags.contains(&"v1.0.0-ann".to_string()));
        assert!(preview.current_branch_tags.contains(&"v1.0.0-light".to_string()));
        assert!(preview.current_branch_tags.contains(&"v1.0.0-ann".to_string()));
        assert!(!preview.current_branch_tags.contains(&"v-side".to_string()));

        // Push with push_tags = "current": should push branch + both lightweight & annotated tags on current branch, NOT v-side
        git_push(local.clone(), "current".to_string(), false).await.unwrap();
        let remote_tags_1 = git_tags(remote.clone()).await.unwrap();
        assert!(remote_tags_1.contains(&"v1.0.0-light".to_string()));
        assert!(remote_tags_1.contains(&"v1.0.0-ann".to_string()));
        assert!(!remote_tags_1.contains(&"v-side".to_string()));

        // Now push with push_tags = "all" (0 outgoing commits, should still push v-side!)
        let preview_after = git_push_preview(local.clone()).await.unwrap();
        assert!(preview_after.has_upstream);
        assert_eq!(preview_after.commits.len(), 0);
        git_push(local.clone(), "all".to_string(), false).await.unwrap();
        let remote_tags_2 = git_tags(remote.clone()).await.unwrap();
        assert!(remote_tags_2.contains(&"v-side".to_string()));

        // Single tag push
        git_create_tag(local.clone(), "v1.0.1".to_string(), None, None, false)
            .await
            .unwrap();
        git_push_tag(local.clone(), "v1.0.1".to_string(), None)
            .await
            .unwrap();
        let remote_tags_3 = git_tags(remote.clone()).await.unwrap();
        assert!(remote_tags_3.contains(&"v1.0.1".to_string()));

        // Delete local + remote tag
        git_delete_tag(local.clone(), "v1.0.1".to_string(), true, None)
            .await
            .unwrap();
        assert!(!git_tags(local.clone()).await.unwrap().contains(&"v1.0.1".to_string()));
        assert!(!git_tags(remote.clone()).await.unwrap().contains(&"v1.0.1".to_string()));

        let _ = fs::remove_dir_all(&local_dir);
        let _ = fs::remove_dir_all(&remote_dir);
    }

    #[tokio::test]
    async fn clones_bare_repo_and_rejects_non_empty_target() {
        let seed_dir = make_temp_dir("clone-seed");
        let bare_dir = make_temp_dir("clone-bare");
        let clone_default_dir = make_temp_dir("clone-default");
        let clone_branch_dir = make_temp_dir("clone-branch");

        let seed = seed_dir.to_string_lossy().to_string();
        let bare = bare_dir.to_string_lossy().to_string();

        run_git(&bare, &["init", "--bare"]).await.unwrap();
        git_init(seed.clone()).await.unwrap();
        run_git(&seed, &["config", "user.email", "houxue@example.com"])
            .await
            .unwrap();
        run_git(&seed, &["config", "user.name", "Houxue Test"])
            .await
            .unwrap();

        fs::write(seed_dir.join("README.md"), "# Seed\n").unwrap();
        git_stage(seed.clone(), vec!["README.md".to_string()])
            .await
            .unwrap();
        git_commit(seed.clone(), "init".to_string(), false)
            .await
            .unwrap();
        let default_branch = git_status(seed.clone()).await.unwrap().branch;
        run_git(&seed, &["remote", "add", "origin", &bare])
            .await
            .unwrap();
        run_git(&seed, &["push", "-u", "origin", &default_branch])
            .await
            .unwrap();

        // Create a side branch with another file and push it
        git_create_branch(seed.clone(), "feat/docs".to_string(), None, Some(true))
            .await
            .unwrap();
        fs::write(seed_dir.join("GUIDE.md"), "# Guide\n").unwrap();
        git_stage(seed.clone(), vec!["GUIDE.md".to_string()])
            .await
            .unwrap();
        git_commit(seed.clone(), "add guide".to_string(), false)
            .await
            .unwrap();
        run_git(&seed, &["push", "-u", "origin", "feat/docs"])
            .await
            .unwrap();

        // Clone default branch into empty directory
        let target_default = clone_default_dir.join("repo");
        let cloned = git_clone(
            bare.clone(),
            target_default.to_string_lossy().to_string(),
            None,
        )
        .await
        .unwrap();
        assert!(Path::new(&cloned).join("README.md").exists());

        // Reject cloning into non-empty directory
        assert!(git_clone(
            bare.clone(),
            target_default.to_string_lossy().to_string(),
            None,
        )
        .await
        .is_err());

        // Clone explicit branch
        let target_branch = clone_branch_dir.join("repo-branch");
        let cloned_branch = git_clone(
            bare,
            target_branch.to_string_lossy().to_string(),
            Some("feat/docs".to_string()),
        )
        .await
        .unwrap();
        assert!(Path::new(&cloned_branch).join("GUIDE.md").exists());
        assert_eq!(git_status(cloned_branch).await.unwrap().branch, "feat/docs");

        let _ = fs::remove_dir_all(&seed_dir);
        let _ = fs::remove_dir_all(&bare_dir);
        let _ = fs::remove_dir_all(&clone_default_dir);
        let _ = fs::remove_dir_all(&clone_branch_dir);
    }

    /// `fetch` / `pull` / `push` must authenticate with the token saved in
    /// Settings instead of relying on the OS credential manager.
    #[tokio::test]
    async fn remote_auth_env_embeds_saved_token_for_https_only() {
        let root = make_temp_dir("remote-auth");
        let root_str = root.to_string_lossy().to_string();
        git_init(root_str.clone()).await.unwrap();

        run_git(&root_str, &["remote", "add", "origin", "https://gitee.com/u/r.git"])
            .await
            .unwrap();

        // No credential stored yet → nothing injected.
        assert!(remote_auth_env(&root_str, Some("origin")).await.is_empty());
        assert!(remote_auth_env(&root_str, None).await.is_empty());

        let credentials_path = root.join("git_credentials.json");
        crate::git_credentials::save_credential_to_path(
            &credentials_path,
            "https://gitee.com/u/r.git",
            "alice",
            "tok-1",
        )
        .unwrap();
        crate::git_credentials::configure_credentials_path(credentials_path);

        let env = remote_auth_env(&root_str, Some("origin")).await;
        let get = |key: &str| {
            env.iter()
                .find(|(k, _)| k == key)
                .map(|(_, v)| v.clone())
                .unwrap_or_else(|| panic!("missing {key} in {env:?}"))
        };
        assert_eq!(get("GIT_CONFIG_COUNT"), "2");
        assert_eq!(
            get("GIT_CONFIG_KEY_0"),
            "http.https://gitee.com/.extraheader"
        );
        // base64("alice:tok-1")
        assert_eq!(
            get("GIT_CONFIG_VALUE_0"),
            "Authorization: Basic YWxpY2U6dG9rLTE="
        );
        // The helper is disabled so the token is not copied into the OS store.
        assert_eq!(get("GIT_CONFIG_KEY_1"), "credential.helper");
        assert_eq!(get("GIT_CONFIG_VALUE_1"), "");

        // SSH remotes authenticate through the agent, never with a token.
        run_git(&root_str, &["remote", "set-url", "origin", "git@gitee.com:u/r.git"])
            .await
            .unwrap();
        assert!(remote_auth_env(&root_str, Some("origin")).await.is_empty());

        let _ = fs::remove_dir_all(&root);
    }

    /// The auth header must travel through the environment: putting it on the
    /// command line made the token readable by other local processes.
    #[test]
    fn auth_config_is_encoded_as_git_config_env() {
        let env = config_env_pairs(vec![
            ("http.https://host/.extraheader".to_string(), "Authorization: Basic x".to_string()),
            ("credential.helper".to_string(), String::new()),
        ]);
        assert_eq!(env[0], ("GIT_CONFIG_COUNT".to_string(), "2".to_string()));
        assert!(!env.iter().any(|(key, _)| key == "-c"));
        assert!(env.iter().all(|(key, _)| key.starts_with("GIT_CONFIG_")));
        assert!(config_env_pairs(Vec::new()).is_empty());
    }

    #[test]
    fn parse_ls_remote_tags_extracts_unique_tag_names() {
        let sample = "\
1111111111111111111111111111111111111111\trefs/tags/v0.1.0\n\
2222222222222222222222222222222222222222\trefs/tags/v0.2.0\n\
3333333333333333333333333333333333333333\trefs/tags/v0.2.0^{}\n\
4444444444444444444444444444444444444444\trefs/heads/main\n\
5555555555555555555555555555555555555555\trefs/tags/v0.2.0\n";
        assert_eq!(parse_ls_remote_tags(sample), vec!["v0.1.0", "v0.2.0"]);
    }

    #[tokio::test]
    async fn reset_cherry_pick_revert_and_stash_round_trip() {
        let dir = make_temp_dir("adv-git");
        let root = dir.to_string_lossy().to_string();
        git_init(root.clone()).await.unwrap();
        run_git(&root, &["config", "user.email", "houxue@example.com"])
            .await
            .unwrap();
        run_git(&root, &["config", "user.name", "Houxue Test"])
            .await
            .unwrap();

        // Commit 1 on default branch
        fs::write(dir.join("a.txt"), "base\n").unwrap();
        git_stage(root.clone(), vec!["a.txt".to_string()]).await.unwrap();
        git_commit(root.clone(), "c1: base".to_string(), false).await.unwrap();
        let default_branch = git_status(root.clone()).await.unwrap().branch;
        let c1_hash = git_log(root.clone(), 0, 5, None, Some("HEAD".to_string()))
            .await
            .unwrap()[0]
            .hash
            .clone();

        // Commit 2 on default branch
        fs::write(dir.join("a.txt"), "main line\n").unwrap();
        git_stage(root.clone(), vec!["a.txt".to_string()]).await.unwrap();
        git_commit(root.clone(), "c2: main edit".to_string(), false).await.unwrap();

        // Side branch from c1 with clean commit (b.txt) and conflicting commit (a.txt)
        git_create_branch(root.clone(), "side".to_string(), Some(c1_hash.clone()), Some(true))
            .await
            .unwrap();
        fs::write(dir.join("b.txt"), "feature b\n").unwrap();
        git_stage(root.clone(), vec!["b.txt".to_string()]).await.unwrap();
        git_commit(root.clone(), "side: add b".to_string(), false).await.unwrap();
        let side_b_hash = git_log(root.clone(), 0, 5, None, Some("HEAD".to_string()))
            .await
            .unwrap()[0]
            .hash
            .clone();

        fs::write(dir.join("a.txt"), "side conflict\n").unwrap();
        git_stage(root.clone(), vec!["a.txt".to_string()]).await.unwrap();
        git_commit(root.clone(), "side: conflict a".to_string(), false).await.unwrap();
        let side_conflict_hash = git_log(root.clone(), 0, 5, None, Some("HEAD".to_string()))
            .await
            .unwrap()[0]
            .hash
            .clone();

        // Switch back to default branch
        git_checkout(root.clone(), default_branch.clone()).await.unwrap();

        // 1. Clean Cherry-Pick + Revert
        let cp_ok = git_cherry_pick(root.clone(), side_b_hash).await.unwrap();
        assert_eq!(cp_ok.status, "ok");
        assert!(dir.join("b.txt").exists());

        let cp_hash = git_log(root.clone(), 0, 5, None, Some("HEAD".to_string()))
            .await
            .unwrap()[0]
            .hash
            .clone();
        let rv_ok = git_revert(root.clone(), cp_hash).await.unwrap();
        assert_eq!(rv_ok.status, "ok");
        assert!(!dir.join("b.txt").exists());

        // 2. Conflicting Cherry-Pick -> cherry-picking state -> Abort
        let cp_conflict = git_cherry_pick(root.clone(), side_conflict_hash).await.unwrap();
        assert_eq!(cp_conflict.status, "conflict");
        assert_eq!(
            git_status(root.clone()).await.unwrap().operation_state,
            "cherry-picking"
        );
        let cp_abort = git_cherry_pick_action(root.clone(), "abort".to_string())
            .await
            .unwrap();
        assert_eq!(cp_abort.status, "ok");
        assert_eq!(git_status(root.clone()).await.unwrap().operation_state, "none");

        // 3. Reset soft / mixed / hard back to c1
        git_reset(root.clone(), "HEAD~1".to_string(), "soft".to_string())
            .await
            .unwrap();
        // Reset back to c1 hard
        git_reset(root.clone(), c1_hash.clone(), "hard".to_string())
            .await
            .unwrap();
        assert_eq!(
            git_log(root.clone(), 0, 5, None, Some("HEAD".to_string()))
                .await
                .unwrap()[0]
                .hash,
            c1_hash
        );

        // Make tracked + untracked edits, test mixed reset & stash round-trip
        fs::write(dir.join("a.txt"), "edited\n").unwrap();
        git_stage(root.clone(), vec!["a.txt".to_string()]).await.unwrap();
        git_reset(root.clone(), c1_hash.clone(), "mixed".to_string())
            .await
            .unwrap();
        let st_after_mixed = git_status(root.clone()).await.unwrap();
        assert!(st_after_mixed.staged.is_empty());
        assert_eq!(st_after_mixed.unstaged.len(), 1);

        // Stash push (including untracked), list, apply, drop, pop
        fs::write(dir.join("untracked.txt"), "hello\n").unwrap();
        git_stash_push(root.clone(), Some("wip save".to_string()), Some(true))
            .await
            .unwrap();
        assert!(!dir.join("untracked.txt").exists());
        let stashes = git_stash_list(root.clone()).await.unwrap();
        assert_eq!(stashes.len(), 1);
        assert_eq!(stashes[0].message, "wip save");

        let pop_res = git_stash_apply(root.clone(), 0, true).await.unwrap();
        assert_eq!(pop_res.status, "ok");
        assert!(dir.join("untracked.txt").exists());
        assert!(git_stash_list(root.clone()).await.unwrap().is_empty());

        // Stash again and drop
        git_stash_push(root.clone(), Some("to drop".to_string()), Some(true))
            .await
            .unwrap();
        assert_eq!(git_stash_list(root.clone()).await.unwrap().len(), 1);
        git_stash_drop(root.clone(), 0).await.unwrap();
        assert!(git_stash_list(root.clone()).await.unwrap().is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn deletes_local_and_remote_branches_safely() {
        let local_dir = make_temp_dir("del-branch-local");
        let bare_dir = make_temp_dir("del-branch-bare");
        let local = local_dir.to_string_lossy().to_string();
        let bare = bare_dir.to_string_lossy().to_string();

        run_git(&bare, &["init", "--bare"]).await.unwrap();
        git_init(local.clone()).await.unwrap();
        run_git(&local, &["config", "user.email", "houxue@example.com"])
            .await
            .unwrap();
        run_git(&local, &["config", "user.name", "Houxue Test"])
            .await
            .unwrap();
        run_git(&local, &["remote", "add", "origin", &bare]).await.unwrap();

        fs::write(local_dir.join("README.md"), "# Init\n").unwrap();
        git_stage(local.clone(), vec!["README.md".to_string()]).await.unwrap();
        git_commit(local.clone(), "init".to_string(), false).await.unwrap();
        let default_branch = git_status(local.clone()).await.unwrap().branch;
        run_git(&local, &["push", "-u", "origin", &default_branch])
            .await
            .unwrap();

        // Create merged branch, push it, then switch back and delete both local & remote
        git_create_branch(local.clone(), "feat/merged".to_string(), None, Some(true))
            .await
            .unwrap();
        run_git(&local, &["push", "-u", "origin", "feat/merged"])
            .await
            .unwrap();
        git_checkout(local.clone(), default_branch.clone()).await.unwrap();

        git_delete_branch(local.clone(), "feat/merged".to_string(), false, false, true)
            .await
            .unwrap();
        let branches_after_1 = git_branches(local.clone()).await.unwrap();
        assert!(!branches_after_1.iter().any(|b| !b.remote && b.name == "feat/merged"));

        // Create unmerged branch (with a commit ahead of its upstream): safe delete fails, force delete succeeds
        git_create_branch(local.clone(), "feat/unmerged".to_string(), None, Some(true))
            .await
            .unwrap();
        fs::write(local_dir.join("work.txt"), "wip\n").unwrap();
        git_stage(local.clone(), vec!["work.txt".to_string()]).await.unwrap();
        git_commit(local.clone(), "wip".to_string(), false).await.unwrap();
        run_git(&local, &["push", "-u", "origin", "feat/unmerged"])
            .await
            .unwrap();
        fs::write(local_dir.join("unpushed.txt"), "unpushed\n").unwrap();
        git_stage(local.clone(), vec!["unpushed.txt".to_string()]).await.unwrap();
        git_commit(local.clone(), "unpushed".to_string(), false).await.unwrap();
        git_checkout(local.clone(), default_branch).await.unwrap();

        assert!(git_delete_branch(local.clone(), "feat/unmerged".to_string(), false, false, false).await.is_err());
        git_delete_branch(local.clone(), "feat/unmerged".to_string(), false, true, false)
            .await
            .unwrap();
        // Remote branch delete directly
        git_delete_branch(local.clone(), "origin/feat/unmerged".to_string(), true, false, false)
            .await
            .unwrap();

        let _ = fs::remove_dir_all(&local_dir);
        let _ = fs::remove_dir_all(&bare_dir);
    }

    #[test]
    fn parse_porcelain_candidates_skips_mode_submodules_and_non_mods() {
        let raw = concat!(
            "# branch.head main\0",
            "1 .M N... 100644 100644 100644 abcdef0 abcdef0 normal.md\0",
            "1 MM N... 100644 100644 100644 abcdef0 1234567 both.md\0",
            "1 .M N... 100644 100644 100755 abcdef0 abcdef0 chmod.sh\0",
            "1 .M S.M. 160000 160000 160000 abcdef0 abcdef0 sub\0",
            "1 .D N... 100644 100644 000000 abcdef0 abcdef0 del.md\0",
            "2 RM N... 100644 100644 100644 abcdef0 1234567 R100 new.md\0old.md\0",
            "? untracked.md\0",
        );
        let (mut payload, candidates) = parse_porcelain_v2_z_with_candidates(raw.as_bytes());
        assert_eq!(candidates, vec!["normal.md", "both.md", "new.md"]);

        let real_diff: HashSet<String> = ["new.md".to_string()].into_iter().collect();
        filter_phantom_unstaged(&mut payload, &candidates, &real_diff);

        let unstaged_paths: Vec<&str> = payload.unstaged.iter().map(|e| e.path.as_str()).collect();
        assert_eq!(unstaged_paths, vec!["chmod.sh", "sub", "del.md", "new.md", "untracked.md"]);
        let staged_paths: Vec<&str> = payload.staged.iter().map(|e| e.path.as_str()).collect();
        assert_eq!(staged_paths, vec!["both.md", "new.md"]);
    }

    #[tokio::test]
    async fn git_status_hides_autocrlf_stat_dirty_lf_files() {
        let dir = make_temp_dir("phantom-autocrlf");
        let root = dir.to_string_lossy().to_string();

        git_init(root.clone()).await.unwrap();
        run_git(&root, &["config", "user.email", "houxue@example.com"])
            .await
            .unwrap();
        run_git(&root, &["config", "user.name", "Houxue Test"])
            .await
            .unwrap();
        run_git(&root, &["config", "core.autocrlf", "true"])
            .await
            .unwrap();

        fs::write(dir.join("phantom.md"), "line1\nline2\n").unwrap();
        fs::write(dir.join("real.md"), "line1\nline2\n").unwrap();
        fs::write(dir.join("both.md"), "line1\nline2\n").unwrap();
        fs::write(dir.join("[id].md"), "line1\nline2\n").unwrap();
        fs::write(dir.join("中文.md"), "你好\n世界\n").unwrap();
        git_stage(
            root.clone(),
            vec![
                "phantom.md".to_string(),
                "real.md".to_string(),
                "both.md".to_string(),
                "[id].md".to_string(),
                "中文.md".to_string(),
            ],
        )
        .await
        .unwrap();
        git_commit(root.clone(), "init".to_string(), false)
            .await
            .unwrap();

        // Also commit a file whose index blob literally contains CRLF
        run_git(&root, &["config", "core.autocrlf", "false"])
            .await
            .unwrap();
        fs::write(dir.join("idx_crlf.md"), "a\r\nb\r\n").unwrap();
        git_stage(root.clone(), vec!["idx_crlf.md".to_string()])
            .await
            .unwrap();
        git_commit(root.clone(), "add crlf blob".to_string(), false)
            .await
            .unwrap();
        run_git(&root, &["config", "core.autocrlf", "true"])
            .await
            .unwrap();

        // Re-checkout tracked LF files so .git/index caches CRLF stat sizes
        for f in ["phantom.md", "real.md", "both.md", "[id].md", "中文.md"] {
            fs::remove_file(dir.join(f)).unwrap();
        }
        run_git(
            &root,
            &[
                "--literal-pathspecs",
                "checkout",
                "--",
                "phantom.md",
                "real.md",
                "both.md",
                "[id].md",
                "中文.md",
            ],
        )
        .await
        .unwrap();

        // Rewrite phantom files with identical LF bytes (stat size differs from CRLF index cache)
        fs::write(dir.join("phantom.md"), "line1\nline2\n").unwrap();
        fs::write(dir.join("[id].md"), "line1\nline2\n").unwrap();
        fs::write(dir.join("中文.md"), "你好\n世界\n").unwrap();
        // Genuine content edit with LF on disk
        fs::write(dir.join("real.md"), "line1\nline2-edited\n").unwrap();
        // Staged real edit + unstaged phantom LF (MM)
        fs::write(dir.join("both.md"), "line1\r\nline2-staged\r\n").unwrap();
        git_stage(root.clone(), vec!["both.md".to_string()])
            .await
            .unwrap();
        fs::write(dir.join("both.md"), "line1\nline2-staged\n").unwrap();
        // Real EOL change where index blob itself stores CRLF
        fs::write(dir.join("idx_crlf.md"), "a\nb\n").unwrap();

        // Sanity check: raw git status DOES report the phantom files
        let raw_status = run_git(
            &root,
            &[
                "--no-optional-locks",
                "status",
                "--porcelain=v2",
                "--untracked-files=all",
                "-z",
            ],
        )
        .await
        .unwrap();
        let raw_parsed = parse_porcelain_v2_z(&raw_status);
        assert!(raw_parsed.unstaged.iter().any(|e| e.path == "phantom.md"));

        // Houxue's git_status must filter out phantom LF entries while keeping real changes
        let status = git_status(root.clone()).await.unwrap();
        let unstaged: Vec<&str> = status.unstaged.iter().map(|e| e.path.as_str()).collect();
        let staged: Vec<&str> = status.staged.iter().map(|e| e.path.as_str()).collect();

        assert!(
            !unstaged.contains(&"phantom.md"),
            "phantom.md should be hidden, got {unstaged:?}"
        );
        assert!(
            !unstaged.contains(&"[id].md"),
            "[id].md should be hidden, got {unstaged:?}"
        );
        assert!(
            !unstaged.contains(&"中文.md"),
            "中文.md should be hidden, got {unstaged:?}"
        );
        assert!(
            !unstaged.contains(&"both.md"),
            "both.md unstaged phantom should be hidden, got {unstaged:?}"
        );
        assert!(
            staged.contains(&"both.md"),
            "both.md staged edit must remain, got {staged:?}"
        );
        assert!(
            unstaged.contains(&"real.md"),
            "real.md must remain, got {unstaged:?}"
        );
        assert!(
            unstaged.contains(&"idx_crlf.md"),
            "idx_crlf.md (CRLF index vs LF disk) must remain, got {unstaged:?}"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn chunk_paths_respects_count_and_byte_limits() {
        assert!(chunk_paths(&[], 2, 10).is_empty());

        let many: Vec<String> = (0..5).map(|i| format!("f{i}.rs")).collect();
        let by_count = chunk_paths(&many, 2, 1024);
        assert_eq!(by_count.len(), 3);
        assert_eq!(by_count[0].len(), 2);
        assert_eq!(by_count[1].len(), 2);
        assert_eq!(by_count[2].len(), 1);

        let long_paths = vec!["a/".repeat(10), "b/".repeat(10), "c/".repeat(10)];
        let by_bytes = chunk_paths(&long_paths, 100, 25);
        assert_eq!(by_bytes.len(), 3);

        // A single path exceeding max_bytes still forms a valid 1-item chunk
        let huge = vec!["x".repeat(50)];
        let single = chunk_paths(&huge, 10, 10);
        assert_eq!(single.len(), 1);
        assert_eq!(single[0].len(), 1);
    }

    #[test]
    fn identity_config_overrides_fill_only_missing_fields_and_append_count() {
        let id = crate::git_credentials::GitIdentity {
            name: "  Alice  ".to_string(),
            email: " alice@example.com ".to_string(),
        };

        assert!(build_identity_config_overrides(true, true, Some(&id), 0).is_empty());
        assert!(build_identity_config_overrides(false, false, None, 0).is_empty());

        let both = build_identity_config_overrides(false, false, Some(&id), 0);
        assert_eq!(
            both,
            vec![
                ("GIT_CONFIG_KEY_0".to_string(), "user.name".to_string()),
                ("GIT_CONFIG_VALUE_0".to_string(), "Alice".to_string()),
                ("GIT_CONFIG_KEY_1".to_string(), "user.email".to_string()),
                (
                    "GIT_CONFIG_VALUE_1".to_string(),
                    "alice@example.com".to_string()
                ),
                ("GIT_CONFIG_COUNT".to_string(), "2".to_string()),
            ]
        );

        let email_only_after_auth = build_identity_config_overrides(true, false, Some(&id), 2);
        assert_eq!(
            email_only_after_auth,
            vec![
                ("GIT_CONFIG_KEY_2".to_string(), "user.email".to_string()),
                (
                    "GIT_CONFIG_VALUE_2".to_string(),
                    "alice@example.com".to_string()
                ),
                ("GIT_CONFIG_COUNT".to_string(), "3".to_string()),
            ]
        );
    }

    #[tokio::test]
    async fn identity_config_overrides_let_git_commit_succeed_without_local_config() {
        let dir = std::env::temp_dir().join(format!("houxue-id-fallback-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let root = dir.to_string_lossy().to_string();
        let empty_global = dir.join("empty.gitconfig");
        fs::write(&empty_global, "").unwrap();

        run_git(&root, &["init"]).await.unwrap();
        fs::write(dir.join("note.txt"), "hello").unwrap();
        run_git(&root, &["add", "note.txt"]).await.unwrap();

        let id = crate::git_credentials::GitIdentity {
            name: "Fallback User".to_string(),
            email: "fallback@example.com".to_string(),
        };
        let env = build_identity_config_overrides(false, false, Some(&id), 0);

        let mut cmd = Command::new("git");
        cmd.env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", &empty_global)
            .env_remove("GIT_AUTHOR_NAME")
            .env_remove("GIT_AUTHOR_EMAIL")
            .env_remove("GIT_COMMITTER_NAME")
            .env_remove("GIT_COMMITTER_EMAIL")
            .envs(env)
            .args(["commit", "-m", "test fallback identity"])
            .current_dir(&root);
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);
        let output = cmd.output().await.unwrap();
        assert!(
            output.status.success(),
            "commit failed: {}",
            String::from_utf8_lossy(&output.stderr)
        );

        let author = run_git(&root, &["log", "-1", "--format=%an <%ae>"])
            .await
            .unwrap();
        assert_eq!(
            String::from_utf8_lossy(&author).trim(),
            "Fallback User <fallback@example.com>"
        );

        let _ = fs::remove_dir_all(&dir);
    }
}
