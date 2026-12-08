use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};
use tokio::process::Command;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const MAX_DIFF_TEXT_BYTES: usize = 1024 * 1024; // 1 MB guard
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

fn split_name_dir(rel: &str) -> (String, String) {
    let norm = rel.replace('\\', "/");
    match norm.rsplit_once('/') {
        Some((dir, name)) => (name.to_string(), dir.replace('/', "\\")),
        None => (norm, String::new()),
    }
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

fn has_binary_null(bytes: &[u8]) -> bool {
    bytes[..bytes.len().min(BINARY_PROBE_BYTES)].contains(&0)
}

fn is_safe_relative_subpath(rel: &str) -> bool {
    let p = Path::new(rel);
    if p.is_absolute() {
        return false;
    }
    !p.components()
        .any(|c| matches!(c, Component::ParentDir | Component::RootDir | Component::Prefix(_)))
}

pub fn parse_porcelain_v2_z(bytes: &[u8]) -> GitStatusPayload {
    let raw = String::from_utf8_lossy(bytes);
    let records: Vec<&str> = raw.split('\0').collect();

    let mut branch = "HEAD".to_string();
    let mut ahead: u32 = 0;
    let mut behind: u32 = 0;
    let mut staged = Vec::new();
    let mut unstaged = Vec::new();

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
            // 2 <XY> ... <path>\0<origPath>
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

    GitStatusPayload {
        is_repo: true,
        branch,
        ahead,
        behind,
        staged,
        unstaged,
    }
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
            });
        }
    }
    commits
}

fn is_image_rel(rel: &str) -> bool {
    let lower = rel.to_ascii_lowercase();
    lower.ends_with(".png")
        || lower.ends_with(".jpg")
        || lower.ends_with(".jpeg")
        || lower.ends_with(".webp")
        || lower.ends_with(".gif")
        || lower.ends_with(".svg")
        || lower.ends_with(".bmp")
}

fn mime_for_rel(rel: &str) -> &'static str {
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

#[tauri::command]
pub async fn git_init(root: String) -> Result<(), String> {
    run_git(&root, &["init"]).await?;
    Ok(())
}

#[tauri::command]
pub async fn git_status(root: String) -> Result<GitStatusPayload, String> {
    match run_git(&root, &["rev-parse", "--is-inside-work-tree"]).await {
        Ok(out) => {
            if String::from_utf8_lossy(&out).trim() != "true" {
                return Ok(GitStatusPayload {
                    is_repo: false,
                    branch: String::new(),
                    ahead: 0,
                    behind: 0,
                    staged: vec![],
                    unstaged: vec![],
                });
            }
        }
        Err(_) => {
            return Ok(GitStatusPayload {
                is_repo: false,
                branch: String::new(),
                ahead: 0,
                behind: 0,
                staged: vec![],
                unstaged: vec![],
            });
        }
    }

    let bytes = run_git(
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
    .await?;
    Ok(parse_porcelain_v2_z(&bytes))
}

fn join_rel_path(root: &str, rel_path: &str) -> PathBuf {
    let mut full = PathBuf::from(root);
    for seg in rel_path.replace('\\', "/").split('/') {
        if !seg.is_empty() {
            full.push(seg);
        }
    }
    full
}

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

#[tauri::command]
pub async fn git_stage(root: String, paths: Vec<String>) -> Result<(), String> {
    if paths.is_empty() {
        return Ok(());
    }
    let mut args: Vec<&str> = vec!["add", "--"];
    for p in &paths {
        args.push(p.as_str());
    }
    run_git(&root, &args).await?;
    Ok(())
}

#[tauri::command]
pub async fn git_unstage(root: String, paths: Vec<String>) -> Result<(), String> {
    if paths.is_empty() {
        return Ok(());
    }
    let mut args: Vec<&str> = vec!["reset", "HEAD", "--"];
    for p in &paths {
        args.push(p.as_str());
    }
    // Fallback to git rm --cached if repo has no HEAD commit yet
    if run_git(&root, &args).await.is_err() {
        let mut rm_args: Vec<&str> = vec!["rm", "--cached", "--"];
        for p in &paths {
            rm_args.push(p.as_str());
        }
        run_git(&root, &rm_args).await?;
    }
    Ok(())
}

#[tauri::command]
pub async fn git_rollback(
    root: String,
    paths: Vec<String>,
    untracked_paths: Vec<String>,
) -> Result<(), String> {
    if !paths.is_empty() {
        let mut args: Vec<&str> = vec!["checkout", "--"];
        for p in &paths {
            args.push(p.as_str());
        }
        run_git(&root, &args).await?;
    }
    for u in untracked_paths {
        if !is_safe_relative_subpath(&u) {
            return Err(format!("拒绝越界路径还原: {u}"));
        }
        let full = join_rel_path(&root, &u);
        if full.exists() {
            trash::delete(&full).map_err(|e| format!("还原未跟踪文件失败: {e}"))?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn git_commit(root: String, message: String, amend: bool) -> Result<String, String> {
    if message.trim().is_empty() {
        return Err("提交信息不能为空".to_string());
    }
    let mut args = vec!["commit", "-m", message.as_str()];
    if amend {
        args.push("--amend");
    }
    run_git(&root, &args).await?;
    let hash_bytes = run_git(&root, &["rev-parse", "--short", "HEAD"]).await?;
    Ok(String::from_utf8_lossy(&hash_bytes).trim().to_string())
}

#[tauri::command]
pub async fn git_last_commit_message(root: String) -> Result<String, String> {
    match run_git(&root, &["log", "-1", "--pretty=%B"]).await {
        Ok(out) => Ok(String::from_utf8_lossy(&out).trim().to_string()),
        Err(_) => Ok(String::new()),
    }
}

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
        skip_str.as_str(),
        limit_str.as_str(),
        "--pretty=format:%H%x1f%h%x1f%an%x1f%ar%x1f%s%x1f%D%x1f%ae%x1f%at%x1f%b%x1e",
    ];
    let branch_ref = branch
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.starts_with('-'));
    if let Some(b) = branch_ref {
        args.push(b);
    } else {
        args.push("--all");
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
        Err(_) => Ok(vec![]),
    }
}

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
            "--format=%(HEAD)%1f%(refname:short)",
        ],
    )
    .await
    .unwrap_or_default();
    let raw = String::from_utf8_lossy(&bytes);
    let mut branches = Vec::new();
    let mut has_head = false;
    for line in raw.lines() {
        let cols: Vec<&str> = line.split('\x1f').collect();
        if cols.len() >= 2 {
            let head = cols[0].trim();
            let name = cols[1].trim();
            if name.is_empty() || name.ends_with("/HEAD") || name.starts_with("(HEAD detached") {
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

#[tauri::command]
pub async fn git_branches(root: String) -> Result<Vec<BranchInfo>, String> {
    let bytes = run_git(
        &root,
        &[
            "branch",
            "-a",
            "--format=%(HEAD)%1f%(refname)%1f%(refname:short)%1f%(upstream:track,nobracket)",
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
            if clean.is_empty()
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

#[tauri::command]
pub async fn git_checkout(root: String, branch: String) -> Result<(), String> {
    let clean = branch.trim().strip_prefix("origin/").unwrap_or(branch.trim());
    if clean.is_empty() || clean.starts_with('-') {
        return Err("无效的分支名称".to_string());
    }
    run_git(&root, &["checkout", clean]).await?;
    Ok(())
}

#[tauri::command]
pub async fn git_create_branch(root: String, name: String) -> Result<(), String> {
    let clean = name.trim();
    if clean.is_empty() || clean.starts_with('-') {
        return Err("无效的分支名称".to_string());
    }
    run_git(&root, &["checkout", "-b", clean]).await?;
    Ok(())
}

#[tauri::command]
pub async fn git_remote_op(root: String, op: String) -> Result<String, String> {
    let out = match op.as_str() {
        "fetch" => run_git(&root, &["fetch", "--all", "--prune"]).await?,
        "pull" => run_git(&root, &["pull"]).await?,
        "push" => run_git(&root, &["push"]).await?,
        _ => return Err(format!("不支持的远程操作: {op}")),
    };
    Ok(String::from_utf8_lossy(&out).trim().to_string())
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
}
