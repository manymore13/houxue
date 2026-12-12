use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex};
use uuid::Uuid;

const MAX_CAT_BYTES: u64 = 512 * 1024; // 512 KB guard
const MAX_FIND_RESULTS: usize = 200;
const MAX_GREP_MATCHES: usize = 100;
const MAX_GREP_FILE_BYTES: u64 = 2 * 1024 * 1024; // 2 MB
const MAX_HISTORY_LEN: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum EscState {
    Normal,
    Esc,
    Csi,
}

type OutputCb = Arc<dyn Fn(&str, String) + Send + Sync>;
type ExitCb = Arc<dyn Fn(&str, i32) + Send + Sync>;

struct ShellSession {
    id: String,
    initial_root: PathBuf,
    cwd: PathBuf,
    line_buf: String,
    history: Vec<String>,
    history_idx: Option<usize>,
    esc_state: EscState,
    last_was_cr: bool,
    on_output: OutputCb,
    on_exit: ExitCb,
}

#[derive(Clone, Default)]
pub struct WorkspaceShellManager {
    sessions: Arc<Mutex<HashMap<String, Arc<Mutex<ShellSession>>>>>,
}

pub fn parse_command_line(input: &str) -> Result<Vec<String>, String> {
    let mut args = Vec::new();
    let mut current = String::new();
    let mut in_token = false;
    let mut quote: Option<char> = None;
    let mut chars = input.chars().peekable();

    while let Some(ch) = chars.next() {
        match quote {
            Some('\'') => {
                if ch == '\'' {
                    quote = None;
                } else {
                    current.push(ch);
                }
            }
            Some('"') => {
                if ch == '"' {
                    quote = None;
                } else if ch == '\\' {
                    if let Some(&next) = chars.peek() {
                        if next == '"' || next == '\\' {
                            current.push(next);
                            chars.next();
                        } else {
                            current.push('\\');
                        }
                    } else {
                        current.push('\\');
                    }
                } else {
                    current.push(ch);
                }
            }
            None => {
                if ch.is_whitespace() {
                    if in_token {
                        args.push(std::mem::take(&mut current));
                        in_token = false;
                    }
                } else if ch == '\'' || ch == '"' {
                    quote = Some(ch);
                    in_token = true;
                } else if ch == '\\' {
                    in_token = true;
                    if let Some(next) = chars.next() {
                        current.push(next);
                    } else {
                        current.push('\\');
                    }
                } else {
                    in_token = true;
                    current.push(ch);
                }
            }
            _ => {}
        }
    }

    if quote.is_some() {
        return Err("命令存在未闭合的引号".to_string());
    }
    if in_token {
        args.push(current);
    }
    Ok(args)
}

fn normalize_path_clean(path: &Path) -> PathBuf {
    let mut stack: Vec<Component<'_>> = Vec::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => match stack.last() {
                Some(Component::Normal(_)) => {
                    stack.pop();
                }
                Some(Component::RootDir) | Some(Component::Prefix(_)) => {}
                _ => stack.push(comp),
            },
            _ => stack.push(comp),
        }
    }
    if stack.is_empty() {
        PathBuf::from(".")
    } else {
        stack.iter().collect()
    }
}

fn strip_verbatim(path: &Path) -> String {
    let raw = path.to_string_lossy().to_string();
    #[cfg(target_os = "windows")]
    {
        if let Some(rest) = raw.strip_prefix(r"\\?\UNC\") {
            return format!(r"\\{rest}");
        }
        if let Some(rest) = raw.strip_prefix(r"\\?\") {
            return rest.to_string();
        }
    }
    raw
}

fn resolve_target_path(cwd: &Path, initial_root: &Path, arg: &str) -> PathBuf {
    let trimmed = arg.trim();
    if trimmed == "~" {
        return initial_root.to_path_buf();
    }
    if let Some(rest) = trimmed.strip_prefix("~/").or_else(|| trimmed.strip_prefix("~\\")) {
        return normalize_path_clean(&initial_root.join(rest));
    }
    let p = Path::new(trimmed);
    if p.is_absolute() {
        normalize_path_clean(p)
    } else {
        normalize_path_clean(&cwd.join(p))
    }
}

fn format_prompt(cwd: &Path) -> String {
    let label = cwd
        .file_name()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| strip_verbatim(cwd));
    format!("\x1b[36mhouxue\x1b[0m:\x1b[32m{label}\x1b[0m$ ")
}

fn to_crlf(text: &str) -> String {
    let normalized = text.replace("\r\n", "\n");
    normalized.replace('\n', "\r\n")
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| format!("创建目标目录失败: {e}"))?;
    let entries = fs::read_dir(src).map_err(|e| format!("读取目录失败: {e}"))?;
    for entry in entries.flatten() {
        let from = entry.path();
        let to = dst.join(entry.file_name());
        if from.is_dir() {
            copy_dir_recursive(&from, &to)?;
        } else {
            fs::copy(&from, &to).map_err(|e| format!("复制文件失败: {e}"))?;
        }
    }
    Ok(())
}

fn should_skip_walk_dir(name: &str) -> bool {
    matches!(
        name.to_ascii_lowercase().as_str(),
        ".git" | "node_modules" | "target" | "dist" | ".vite"
    )
}

fn collect_find_matches(
    base: &Path,
    dir: &Path,
    needle: Option<&str>,
    out: &mut Vec<String>,
) -> Result<(), String> {
    if out.len() >= MAX_FIND_RESULTS {
        return Ok(());
    }
    let mut entries: Vec<_> = fs::read_dir(dir)
        .map_err(|e| format!("遍历目录失败: {e}"))?
        .flatten()
        .collect();
    entries.sort_by_key(|e| e.file_name());

    for entry in entries {
        if out.len() >= MAX_FIND_RESULTS {
            break;
        }
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let is_dir = path.is_dir();
        if is_dir && should_skip_walk_dir(&name) {
            continue;
        }

        let rel = path
            .strip_prefix(base)
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_else(|_| name.clone());

        let matched = match needle {
            Some(q) => rel.to_ascii_lowercase().contains(&q.to_ascii_lowercase()),
            None => true,
        };
        if matched {
            out.push(if is_dir { format!("{rel}/") } else { rel });
        }
        if is_dir {
            collect_find_matches(base, &path, needle, out)?;
        }
    }
    Ok(())
}

fn grep_file(
    base: &Path,
    file: &Path,
    pattern: &str,
    ignore_case: bool,
    out: &mut Vec<String>,
) {
    if out.len() >= MAX_GREP_MATCHES {
        return;
    }
    let Ok(meta) = fs::metadata(file) else {
        return;
    };
    if meta.len() > MAX_GREP_FILE_BYTES {
        return;
    }
    let Ok(mut f) = File::open(file) else {
        return;
    };
    let mut buf = Vec::new();
    if f.read_to_end(&mut buf).is_err() {
        return;
    }
    if buf.iter().take(4096).any(|&b| b == 0) {
        return;
    }
    let Ok(text) = std::str::from_utf8(&buf) else {
        return;
    };

    let rel = file
        .strip_prefix(base)
        .map(|p| p.to_string_lossy().replace('\\', "/"))
        .unwrap_or_else(|_| strip_verbatim(file));
    let pat_lower = if ignore_case {
        pattern.to_ascii_lowercase()
    } else {
        String::new()
    };

    for (idx, line) in text.lines().enumerate() {
        if out.len() >= MAX_GREP_MATCHES {
            break;
        }
        let match_pos = if ignore_case {
            line.to_ascii_lowercase().find(&pat_lower)
        } else {
            line.find(pattern)
        };
        if let Some(pos) = match_pos {
            let end = (pos + pattern.len()).min(line.len());
            if line.is_char_boundary(pos) && line.is_char_boundary(end) {
                let highlighted = format!(
                    "{}\x1b[31m{}\x1b[0m{}",
                    &line[..pos],
                    &line[pos..end],
                    &line[end..]
                );
                out.push(format!("\x1b[35m{rel}\x1b[0m:\x1b[33m{}\x1b[0m:{highlighted}", idx + 1));
            } else {
                out.push(format!("\x1b[35m{rel}\x1b[0m:\x1b[33m{}\x1b[0m:{line}", idx + 1));
            }
        }
    }
}

fn grep_walk(
    base: &Path,
    target: &Path,
    pattern: &str,
    ignore_case: bool,
    out: &mut Vec<String>,
) -> Result<(), String> {
    if out.len() >= MAX_GREP_MATCHES {
        return Ok(());
    }
    if target.is_file() {
        grep_file(base, target, pattern, ignore_case, out);
        return Ok(());
    }
    if !target.is_dir() {
        return Err(format!("路径不存在: {}", strip_verbatim(target)));
    }
    let mut entries: Vec<_> = fs::read_dir(target)
        .map_err(|e| format!("读取目录失败: {e}"))?
        .flatten()
        .collect();
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        if out.len() >= MAX_GREP_MATCHES {
            break;
        }
        let p = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if p.is_dir() {
            if !should_skip_walk_dir(&name) {
                grep_walk(base, &p, pattern, ignore_case, out)?;
            }
        } else {
            grep_file(base, &p, pattern, ignore_case, out);
        }
    }
    Ok(())
}

#[derive(Debug, PartialEq, Eq)]
enum SyncCmdOutcome {
    Output(String),
    Clear,
    Exit,
    AsyncGit(Vec<String>),
}

fn cmd_help() -> String {
    [
        "Houxue 内置工作区 Shell 支持以下命令:",
        "  文件浏览: pwd, cd [dir], ls [-a] [-l] [dir], cat <file>, find [dir] [text], grep [-i] <pat> [path]",
        "  文件操作: mkdir [-p] <dir...>, touch <file...>, cp [-r] <src> <dst>, mv <src> <dst>, rm [-rf] <path...>",
        "  Git 命令: git status | init | clone | branch | checkout | add | commit -m <msg> | log [-n N] | tag | fetch | pull | push",
        "  终端控制: echo <text>, clear, help, exit  (支持 Ctrl+C / Ctrl+L / ↑↓ 历史 / Tab 补全)",
    ]
    .join("\n")
}

fn cmd_ls(cwd: &Path, initial_root: &Path, args: &[String]) -> Result<String, String> {
    let mut show_all = false;
    let mut long_fmt = false;
    let mut target_arg: Option<&str> = None;

    for a in args {
        if a.starts_with('-') && a.len() > 1 {
            for ch in a.chars().skip(1) {
                match ch {
                    'a' => show_all = true,
                    'l' => long_fmt = true,
                    _ => return Err(format!("ls: 不支持的选项 -{ch}")),
                }
            }
        } else if target_arg.is_none() {
            target_arg = Some(a.as_str());
        }
    }

    let target = target_arg
        .map(|a| resolve_target_path(cwd, initial_root, a))
        .unwrap_or_else(|| cwd.to_path_buf());

    if !target.exists() {
        return Err(format!("ls: 路径不存在: {}", strip_verbatim(&target)));
    }
    if target.is_file() {
        return Ok(target
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_string());
    }

    let mut dirs = Vec::new();
    let mut files = Vec::new();
    let entries = fs::read_dir(&target).map_err(|e| format!("ls: 无法读取目录: {e}"))?;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if !show_all && name.starts_with('.') {
            continue;
        }
        let meta = entry.metadata().ok();
        let is_dir = meta.as_ref().map(|m| m.is_dir()).unwrap_or(false);
        let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
        if is_dir {
            dirs.push((name, size));
        } else {
            files.push((name, size));
        }
    }

    dirs.sort_by(|a, b| a.0.to_lowercase().cmp(&b.0.to_lowercase()));
    files.sort_by(|a, b| a.0.to_lowercase().cmp(&b.0.to_lowercase()));

    let mut lines = Vec::new();
    for (name, _) in dirs {
        if long_fmt {
            lines.push(format!("drwxr-xr-x       <DIR>  \x1b[34m{name}/\x1b[0m"));
        } else {
            lines.push(format!("\x1b[34m{name}/\x1b[0m"));
        }
    }
    for (name, size) in files {
        if long_fmt {
            lines.push(format!("-rw-r--r--  {:>10}  {name}", size));
        } else {
            lines.push(name);
        }
    }

    Ok(if long_fmt {
        lines.join("\n")
    } else {
        lines.join("  ")
    })
}

fn cmd_cat(cwd: &Path, initial_root: &Path, args: &[String]) -> Result<String, String> {
    let target_arg = args.first().ok_or("cat: 请指定文件名")?;
    let target = resolve_target_path(cwd, initial_root, target_arg);
    let meta = fs::metadata(&target).map_err(|e| format!("cat: 无法访问文件: {e}"))?;
    if meta.is_dir() {
        return Err(format!("cat: {} 是目录", strip_verbatim(&target)));
    }
    if meta.len() > MAX_CAT_BYTES {
        return Err(format!(
            "cat: 文件超过 512KB ({} bytes)，请在编辑器中查看",
            meta.len()
        ));
    }
    let bytes = fs::read(&target).map_err(|e| format!("cat: 读取失败: {e}"))?;
    if bytes.iter().take(4096).any(|&b| b == 0) {
        return Err("cat: 检测到二进制文件，已跳过输出".to_string());
    }
    String::from_utf8(bytes).map_err(|_| "cat: 文件不是有效的 UTF-8 文本".to_string())
}

fn cmd_mkdir(cwd: &Path, initial_root: &Path, args: &[String]) -> Result<String, String> {
    let mut recursive = false;
    let mut targets = Vec::new();
    for a in args {
        if a == "-p" {
            recursive = true;
        } else {
            targets.push(a);
        }
    }
    if targets.is_empty() {
        return Err("mkdir: 请指定目录名".to_string());
    }
    for t in targets {
        let p = resolve_target_path(cwd, initial_root, t);
        if recursive {
            fs::create_dir_all(&p).map_err(|e| format!("mkdir: 创建目录失败: {e}"))?;
        } else {
            fs::create_dir(&p).map_err(|e| format!("mkdir: 创建目录失败: {e}"))?;
        }
    }
    Ok(String::new())
}

fn cmd_touch(cwd: &Path, initial_root: &Path, args: &[String]) -> Result<String, String> {
    if args.is_empty() {
        return Err("touch: 请指定文件名".to_string());
    }
    for t in args {
        let p = resolve_target_path(cwd, initial_root, t);
        if !p.exists() {
            if let Some(parent) = p.parent() {
                fs::create_dir_all(parent).map_err(|e| format!("touch: 创建父目录失败: {e}"))?;
            }
            File::create(&p).map_err(|e| format!("touch: 创建文件失败: {e}"))?;
        }
    }
    Ok(String::new())
}

fn cmd_rm(cwd: &Path, initial_root: &Path, args: &[String]) -> Result<String, String> {
    let mut recursive = false;
    let mut force = false;
    let mut targets = Vec::new();
    for a in args {
        if a.starts_with('-') && a.len() > 1 {
            for ch in a.chars().skip(1) {
                match ch {
                    'r' | 'R' => recursive = true,
                    'f' => force = true,
                    _ => return Err(format!("rm: 不支持的选项 -{ch}")),
                }
            }
        } else {
            targets.push(a);
        }
    }
    if targets.is_empty() {
        return Err("rm: 请指定要删除的路径".to_string());
    }
    for t in targets {
        let p = resolve_target_path(cwd, initial_root, t);
        if !p.exists() {
            if force {
                continue;
            }
            return Err(format!("rm: 路径不存在: {t}"));
        }
        if p == *cwd || p == *initial_root {
            return Err("rm: 禁止直接删除当前工作区根目录".to_string());
        }
        if p.is_dir() {
            if !recursive {
                return Err(format!("rm: {t} 是目录，请使用 rm -r"));
            }
            fs::remove_dir_all(&p).map_err(|e| format!("rm: 删除目录失败: {e}"))?;
        } else {
            fs::remove_file(&p).map_err(|e| format!("rm: 删除文件失败: {e}"))?;
        }
    }
    Ok(String::new())
}

fn cmd_mv(cwd: &Path, initial_root: &Path, args: &[String]) -> Result<String, String> {
    if args.len() < 2 {
        return Err("mv: 用法 mv <src> <dst>".to_string());
    }
    let src = resolve_target_path(cwd, initial_root, &args[0]);
    let mut dst = resolve_target_path(cwd, initial_root, &args[1]);
    if !src.exists() {
        return Err(format!("mv: 源路径不存在: {}", args[0]));
    }
    if dst.is_dir() {
        if let Some(name) = src.file_name() {
            dst = dst.join(name);
        }
    }
    fs::rename(&src, &dst).map_err(|e| format!("mv: 移动失败: {e}"))?;
    Ok(String::new())
}

fn cmd_cp(cwd: &Path, initial_root: &Path, args: &[String]) -> Result<String, String> {
    let mut recursive = false;
    let mut paths = Vec::new();
    for a in args {
        if a == "-r" || a == "-R" {
            recursive = true;
        } else {
            paths.push(a);
        }
    }
    if paths.len() < 2 {
        return Err("cp: 用法 cp [-r] <src> <dst>".to_string());
    }
    let src = resolve_target_path(cwd, initial_root, paths[0]);
    let mut dst = resolve_target_path(cwd, initial_root, paths[1]);
    if !src.exists() {
        return Err(format!("cp: 源路径不存在: {}", paths[0]));
    }
    if src.is_dir() {
        if !recursive {
            return Err("cp: 源路径为目录，请加上 -r".to_string());
        }
        if dst.is_dir() {
            if let Some(name) = src.file_name() {
                dst = dst.join(name);
            }
        }
        copy_dir_recursive(&src, &dst)?;
    } else {
        if dst.is_dir() {
            if let Some(name) = src.file_name() {
                dst = dst.join(name);
            }
        }
        if let Some(parent) = dst.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("cp: 创建目录失败: {e}"))?;
        }
        fs::copy(&src, &dst).map_err(|e| format!("cp: 复制失败: {e}"))?;
    }
    Ok(String::new())
}

fn cmd_find(cwd: &Path, initial_root: &Path, args: &[String]) -> Result<String, String> {
    let (search_root, needle) = match args.len() {
        0 => (cwd.to_path_buf(), None),
        1 => {
            let candidate = resolve_target_path(cwd, initial_root, &args[0]);
            if candidate.is_dir() {
                (candidate, None)
            } else {
                (cwd.to_path_buf(), Some(args[0].as_str()))
            }
        }
        _ => (
            resolve_target_path(cwd, initial_root, &args[0]),
            Some(args[1].as_str()),
        ),
    };

    if !search_root.is_dir() {
        return Err(format!("find: 目录不存在: {}", strip_verbatim(&search_root)));
    }
    let mut out = Vec::new();
    collect_find_matches(&search_root, &search_root, needle, &mut out)?;
    if out.len() >= MAX_FIND_RESULTS {
        out.push(format!("... (已截断，仅显示前 {MAX_FIND_RESULTS} 条)"));
    }
    Ok(out.join("\n"))
}

fn cmd_grep(cwd: &Path, initial_root: &Path, args: &[String]) -> Result<String, String> {
    let mut ignore_case = false;
    let mut positional = Vec::new();
    for a in args {
        if a == "-i" {
            ignore_case = true;
        } else {
            positional.push(a);
        }
    }
    let pattern = positional.first().ok_or("grep: 用法 grep [-i] <pattern> [path]")?;
    let target = positional
        .get(1)
        .map(|p| resolve_target_path(cwd, initial_root, p))
        .unwrap_or_else(|| cwd.to_path_buf());
    let base = if target.is_dir() {
        target.as_path()
    } else {
        target.parent().unwrap_or(cwd)
    };
    let mut out = Vec::new();
    grep_walk(base, &target, pattern, ignore_case, &mut out)?;
    if out.len() >= MAX_GREP_MATCHES {
        out.push(format!("... (已截断，仅显示前 {MAX_GREP_MATCHES} 条匹配)"));
    }
    Ok(out.join("\n"))
}

fn execute_sync_command(
    cwd: &mut PathBuf,
    initial_root: &Path,
    line: &str,
) -> Result<SyncCmdOutcome, String> {
    let tokens = parse_command_line(line)?;
    if tokens.is_empty() {
        return Ok(SyncCmdOutcome::Output(String::new()));
    }
    let cmd = tokens[0].as_str();
    let args = &tokens[1..];

    match cmd {
        "help" => Ok(SyncCmdOutcome::Output(cmd_help())),
        "clear" => Ok(SyncCmdOutcome::Clear),
        "exit" | "quit" => Ok(SyncCmdOutcome::Exit),
        "pwd" => Ok(SyncCmdOutcome::Output(strip_verbatim(cwd))),
        "cd" => {
            let target = match args.first() {
                Some(arg) => resolve_target_path(cwd, initial_root, arg),
                None => initial_root.to_path_buf(),
            };
            if !target.is_dir() {
                return Err(format!("cd: 目录不存在: {}", strip_verbatim(&target)));
            }
            *cwd = target;
            Ok(SyncCmdOutcome::Output(String::new()))
        }
        "ls" | "dir" => Ok(SyncCmdOutcome::Output(cmd_ls(cwd, initial_root, args)?)),
        "cat" | "type" => Ok(SyncCmdOutcome::Output(cmd_cat(cwd, initial_root, args)?)),
        "mkdir" => Ok(SyncCmdOutcome::Output(cmd_mkdir(cwd, initial_root, args)?)),
        "touch" => Ok(SyncCmdOutcome::Output(cmd_touch(cwd, initial_root, args)?)),
        "rm" => Ok(SyncCmdOutcome::Output(cmd_rm(cwd, initial_root, args)?)),
        "mv" => Ok(SyncCmdOutcome::Output(cmd_mv(cwd, initial_root, args)?)),
        "cp" => Ok(SyncCmdOutcome::Output(cmd_cp(cwd, initial_root, args)?)),
        "find" => Ok(SyncCmdOutcome::Output(cmd_find(cwd, initial_root, args)?)),
        "grep" => Ok(SyncCmdOutcome::Output(cmd_grep(cwd, initial_root, args)?)),
        "echo" => Ok(SyncCmdOutcome::Output(args.join(" "))),
        "git" => Ok(SyncCmdOutcome::AsyncGit(args.to_vec())),
        other => Err(format!(
            "未知命令 '{other}'。当前沙箱终端支持基础工作区与 Git 命令，输入 help 查看列表。"
        )),
    }
}

async fn execute_git_subcommand(
    cwd: PathBuf,
    initial_root: PathBuf,
    args: Vec<String>,
) -> Result<String, String> {
    let root = strip_verbatim(&cwd);
    let Some(sub) = args.first().map(String::as_str) else {
        return Ok("用法: git <status|init|clone|branch|checkout|add|commit|log|tag|fetch|pull|push>".to_string());
    };
    let rest = &args[1..];

    match sub {
        "init" => {
            let target = rest
                .first()
                .map(|a| strip_verbatim(&resolve_target_path(&cwd, &initial_root, a)))
                .unwrap_or_else(|| root.clone());
            fs::create_dir_all(&target).map_err(|e| format!("初始化目录失败: {e}"))?;
            crate::git_engine::git_init(target.clone()).await?;
            Ok(format!("Initialized empty Git repository in {target}"))
        }
        "clone" => {
            let mut branch: Option<String> = None;
            let mut positional: Vec<String> = Vec::new();
            let mut i = 0;
            while i < rest.len() {
                if (rest[i] == "-b" || rest[i] == "--branch") && i + 1 < rest.len() {
                    branch = Some(rest[i + 1].clone());
                    i += 2;
                } else {
                    positional.push(rest[i].clone());
                    i += 1;
                }
            }
            let url = positional.first().ok_or("git clone: 请提供仓库 URL")?;
            let default_name = url
                .trim_end_matches('/')
                .rsplit('/')
                .next()
                .unwrap_or("repo")
                .trim_end_matches(".git");
            let target_dir = positional
                .get(1)
                .map(|d| resolve_target_path(&cwd, &initial_root, d))
                .unwrap_or_else(|| cwd.join(if default_name.is_empty() { "repo" } else { default_name }));
            let cloned = crate::git_engine::git_clone(
                url.clone(),
                strip_verbatim(&target_dir),
                branch,
            )
            .await?;
            Ok(format!("Cloned into {cloned}"))
        }
        "status" => {
            let st = crate::git_engine::git_status(root).await?;
            if !st.is_repo {
                return Err("fatal: not a git repository".to_string());
            }
            let mut lines = vec![format!(
                "On branch \x1b[36m{}\x1b[0m (ahead {}, behind {})",
                st.branch, st.ahead, st.behind
            )];
            if st.staged.is_empty() && st.unstaged.is_empty() {
                lines.push("nothing to commit, working tree clean".to_string());
            } else {
                if !st.staged.is_empty() {
                    lines.push("Changes to be committed:".to_string());
                    for f in &st.staged {
                        lines.push(format!("  \x1b[32m{:<2} {}\x1b[0m", f.status, f.path));
                    }
                }
                if !st.unstaged.is_empty() {
                    lines.push("Changes not staged / untracked:".to_string());
                    for f in &st.unstaged {
                        let tag = if f.untracked { "??" } else { f.status.as_str() };
                        lines.push(format!("  \x1b[31m{:<2} {}\x1b[0m", tag, f.path));
                    }
                }
            }
            Ok(lines.join("\n"))
        }
        "branch" => {
            if let Some(new_name) = rest.first().filter(|s| !s.starts_with('-')) {
                crate::git_engine::git_create_branch(root, new_name.clone(), None, Some(true)).await?;
                return Ok(format!("Switched to a new branch '{new_name}'"));
            }
            let branches = crate::git_engine::git_branches(root).await?;
            let lines: Vec<String> = branches
                .into_iter()
                .map(|b| {
                    if b.current {
                        format!("\x1b[32m* {}\x1b[0m", b.name)
                    } else if b.remote {
                        format!("  \x1b[31mremotes/{}\x1b[0m", b.name)
                    } else {
                        format!("  {}", b.name)
                    }
                })
                .collect();
            Ok(lines.join("\n"))
        }
        "checkout" => {
            let target = rest.first().ok_or("git checkout: 请指定分支名")?;
            crate::git_engine::git_checkout(root, target.clone()).await?;
            Ok(format!("Switched to '{target}'"))
        }
        "add" => {
            if rest.is_empty() {
                return Err("git add: 请指定路径或 .".to_string());
            }
            let paths: Vec<String> = if rest.iter().any(|a| a == "-A" || a == "--all") {
                vec![".".to_string()]
            } else {
                rest.to_vec()
            };
            crate::git_engine::git_stage(root, paths).await?;
            Ok(String::new())
        }
        "commit" => {
            let mut msg: Option<String> = None;
            let mut amend = false;
            let mut i = 0;
            while i < rest.len() {
                match rest[i].as_str() {
                    "-m" if i + 1 < rest.len() => {
                        msg = Some(rest[i + 1].clone());
                        i += 2;
                    }
                    "--amend" => {
                        amend = true;
                        i += 1;
                    }
                    _ => i += 1,
                }
            }
            let message = msg.ok_or("git commit: 请使用 -m \"message\" 指定提交说明")?;
            let out = crate::git_engine::git_commit(root, message, amend).await?;
            Ok(out)
        }
        "log" => {
            let mut limit = 15usize;
            let mut i = 0;
            while i < rest.len() {
                if rest[i] == "-n" && i + 1 < rest.len() {
                    if let Ok(n) = rest[i + 1].parse::<usize>() {
                        limit = n.clamp(1, 100);
                    }
                    i += 2;
                } else if let Some(num) = rest[i].strip_prefix('-').and_then(|s| s.parse::<usize>().ok()) {
                    limit = num.clamp(1, 100);
                    i += 1;
                } else {
                    i += 1;
                }
            }
            let entries = crate::git_engine::git_log(root, 0, limit, None, None).await?;
            let lines: Vec<String> = entries
                .into_iter()
                .map(|c| {
                    let refs_part = c
                        .refs
                        .as_deref()
                        .filter(|r| !r.is_empty())
                        .map(|r| format!(" \x1b[36m({r})\x1b[0m"))
                        .unwrap_or_default();
                    format!(
                        "\x1b[33m{}\x1b[0m{refs_part} {} \x1b[90m<{}>\x1b[0m",
                        c.short_hash, c.message, c.author
                    )
                })
                .collect();
            Ok(lines.join("\n"))
        }
        "tag" => {
            if let Some(name) = rest.first().filter(|s| !s.starts_with('-')) {
                crate::git_engine::git_create_tag(root, name.clone(), None, None, false).await?;
                Ok(format!("Created tag '{name}'"))
            } else {
                let tags = crate::git_engine::git_tags(root).await?;
                Ok(tags.join("\n"))
            }
        }
        "fetch" => crate::git_engine::git_remote_op(root, "fetch".to_string()).await,
        "pull" => crate::git_engine::git_remote_op(root, "pull".to_string()).await,
        "push" => {
            let force = rest.iter().any(|a| a == "--force" || a == "-f" || a == "--force-with-lease");
            let tag_mode = if rest.iter().any(|a| a == "--tags") {
                "all"
            } else {
                "none"
            };
            crate::git_engine::git_push(root, tag_mode.to_string(), force).await
        }
        other => Err(format!(
            "git {other}: 暂未在内置终端中支持，请在 Git 面板操作或使用 status/init/clone/branch/checkout/add/commit/log/tag/fetch/pull/push"
        )),
    }
}

fn spawn_async_git_task(
    session_arc: Arc<Mutex<ShellSession>>,
    cwd: PathBuf,
    initial_root: PathBuf,
    args: Vec<String>,
) {
    let run_future = async move {
        let res = execute_git_subcommand(cwd, initial_root, args).await;
        let (id, prompt, cb) = {
            let guard = match session_arc.lock() {
                Ok(g) => g,
                Err(_) => return,
            };
            (guard.id.clone(), format_prompt(&guard.cwd), guard.on_output.clone())
        };
        match res {
            Ok(out) => {
                if !out.is_empty() {
                    cb(&id, format!("{}\r\n{prompt}", to_crlf(&out)));
                } else {
                    cb(&id, prompt);
                }
            }
            Err(err) => {
                cb(&id, format!("\x1b[31m{}\x1b[0m\r\n{prompt}", to_crlf(&err)));
            }
        }
    };

    if let Ok(handle) = tokio::runtime::Handle::try_current() {
        handle.spawn(run_future);
    } else {
        std::thread::spawn(move || {
            if let Ok(rt) = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
            {
                rt.block_on(run_future);
            }
        });
    }
}

fn complete_tab_input(cwd: &Path, line_buf: &mut String) -> Option<String> {
    let last_ws = line_buf.rfind(char::is_whitespace).map(|i| i + 1).unwrap_or(0);
    let prefix = &line_buf[last_ws..];
    if prefix.contains('/') || prefix.contains('\\') {
        return None;
    }

    let entries = fs::read_dir(cwd).ok()?;
    let mut matches = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with(prefix) {
            let suffix = if entry.path().is_dir() { "/" } else { "" };
            matches.push(format!("{name}{suffix}"));
        }
    }
    matches.sort();

    if matches.is_empty() {
        return None;
    }
    if matches.len() == 1 {
        let add = &matches[0][prefix.len()..];
        line_buf.push_str(add);
        return Some(add.to_string());
    }

    let first = &matches[0];
    let mut common_len = first.len();
    for m in &matches[1..] {
        common_len = first
            .chars()
            .zip(m.chars())
            .take(common_len)
            .take_while(|(a, b)| a == b)
            .map(|(a, _)| a.len_utf8())
            .sum();
    }
    if common_len > prefix.len() && first.is_char_boundary(common_len) {
        let add = &first[prefix.len()..common_len];
        line_buf.push_str(add);
        return Some(add.to_string());
    }

    let prompt = format_prompt(cwd);
    Some(format!("\r\n{}\r\n{prompt}{line_buf}", matches.join("  ")))
}

impl WorkspaceShellManager {
    pub fn kill_all(&self) {
        if let Ok(mut map) = self.sessions.lock() {
            map.clear();
        }
    }

    pub fn active_count(&self) -> usize {
        self.sessions.lock().map(|map| map.len()).unwrap_or(0)
    }

    pub fn spawn_with_callbacks<FOut, FExit>(
        &self,
        _shell: &str,
        cwd: &str,
        _cols: u16,
        _rows: u16,
        on_output: FOut,
        on_exit: FExit,
    ) -> Result<String, String>
    where
        FOut: Fn(&str, String) + Send + Sync + 'static,
        FExit: Fn(&str, i32) + Send + Sync + 'static,
    {
        let root = if !cwd.trim().is_empty() && Path::new(cwd).is_dir() {
            normalize_path_clean(Path::new(cwd))
        } else {
            std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."))
        };

        let id = Uuid::new_v4().to_string();
        let out_cb: OutputCb = Arc::new(on_output);
        let exit_cb: ExitCb = Arc::new(on_exit);
        let prompt = format_prompt(&root);

        let session = Arc::new(Mutex::new(ShellSession {
            id: id.clone(),
            initial_root: root.clone(),
            cwd: root,
            line_buf: String::new(),
            history: Vec::new(),
            history_idx: None,
            esc_state: EscState::Normal,
            last_was_cr: false,
            on_output: out_cb.clone(),
            on_exit: exit_cb,
        }));

        {
            let mut map = self.sessions.lock().map_err(|_| "Shell 锁异常")?;
            map.insert(id.clone(), session);
        }

        out_cb(
            &id,
            format!("Houxue Workspace Shell (输入 help 查看命令)\r\n{prompt}"),
        );
        Ok(id)
    }

    pub fn write(&self, session_id: &str, data: &str) -> Result<(), String> {
        let session_arc = {
            let map = self.sessions.lock().map_err(|_| "Shell 锁异常")?;
            map.get(session_id).cloned()
        };
        let Some(session_arc) = session_arc else {
            return Ok(());
        };

        let mut exit_cb_to_call: Option<ExitCb> = None;

        for ch in data.chars() {
            let mut async_task: Option<(PathBuf, PathBuf, Vec<String>)> = None;
            let mut out_chunk = String::new();
            let out_cb: OutputCb;

            {
                let mut sess = session_arc.lock().map_err(|_| "Shell 会话锁异常")?;
                out_cb = sess.on_output.clone();

                match sess.esc_state {
                    EscState::Esc => {
                        sess.esc_state = if ch == '[' {
                            EscState::Csi
                        } else {
                            EscState::Normal
                        };
                        continue;
                    }
                    EscState::Csi => {
                        if ch == 'A' {
                            if !sess.history.is_empty() {
                                let next_idx = match sess.history_idx {
                                    Some(i) => i.saturating_sub(1),
                                    None => sess.history.len() - 1,
                                };
                                sess.history_idx = Some(next_idx);
                                sess.line_buf = sess.history[next_idx].clone();
                                let prompt = format_prompt(&sess.cwd);
                                out_chunk.push_str(&format!("\r\x1b[K{prompt}{}", sess.line_buf));
                            }
                            sess.esc_state = EscState::Normal;
                        } else if ch == 'B' {
                            if let Some(i) = sess.history_idx {
                                if i + 1 < sess.history.len() {
                                    let next_idx = i + 1;
                                    sess.history_idx = Some(next_idx);
                                    sess.line_buf = sess.history[next_idx].clone();
                                } else {
                                    sess.history_idx = None;
                                    sess.line_buf.clear();
                                }
                                let prompt = format_prompt(&sess.cwd);
                                out_chunk.push_str(&format!("\r\x1b[K{prompt}{}", sess.line_buf));
                            }
                            sess.esc_state = EscState::Normal;
                        } else if ('\x40'..='\x7e').contains(&ch) {
                            sess.esc_state = EscState::Normal;
                        }
                        if !out_chunk.is_empty() {
                            drop(sess);
                            out_cb(session_id, out_chunk);
                        }
                        continue;
                    }
                    EscState::Normal => {}
                }

                if ch == '\n' && sess.last_was_cr {
                    sess.last_was_cr = false;
                    continue;
                }
                sess.last_was_cr = ch == '\r';

                match ch {
                    '\x1b' => {
                        sess.esc_state = EscState::Esc;
                    }
                    '\r' | '\n' => {
                        let line = std::mem::take(&mut sess.line_buf);
                        sess.history_idx = None;
                        let trimmed = line.trim().to_string();
                        if !trimmed.is_empty() {
                            if sess.history.last() != Some(&trimmed) {
                                sess.history.push(trimmed.clone());
                                if sess.history.len() > MAX_HISTORY_LEN {
                                    sess.history.remove(0);
                                }
                            }
                        }
                        out_chunk.push_str("\r\n");

                        let s = &mut *sess;
                        match execute_sync_command(&mut s.cwd, &s.initial_root, &trimmed) {
                            Ok(SyncCmdOutcome::Output(out)) => {
                                if !out.is_empty() {
                                    out_chunk.push_str(&to_crlf(&out));
                                    out_chunk.push_str("\r\n");
                                }
                                out_chunk.push_str(&format_prompt(&sess.cwd));
                            }
                            Ok(SyncCmdOutcome::Clear) => {
                                out_chunk.push_str("\x1b[2J\x1b[H");
                                out_chunk.push_str(&format_prompt(&sess.cwd));
                            }
                            Ok(SyncCmdOutcome::Exit) => {
                                exit_cb_to_call = Some(sess.on_exit.clone());
                            }
                            Ok(SyncCmdOutcome::AsyncGit(args)) => {
                                async_task = Some((sess.cwd.clone(), sess.initial_root.clone(), args));
                            }
                            Err(err) => {
                                out_chunk.push_str("\x1b[31m");
                                out_chunk.push_str(&to_crlf(&err));
                                out_chunk.push_str("\x1b[0m\r\n");
                                out_chunk.push_str(&format_prompt(&sess.cwd));
                            }
                        }
                    }
                    '\x7f' | '\x08' => {
                        if sess.line_buf.pop().is_some() {
                            out_chunk.push_str("\x08 \x08");
                        }
                    }
                    '\x03' => {
                        sess.line_buf.clear();
                        sess.history_idx = None;
                        let prompt = format_prompt(&sess.cwd);
                        out_chunk.push_str(&format!("^C\r\n{prompt}"));
                    }
                    '\x0c' => {
                        let prompt = format_prompt(&sess.cwd);
                        out_chunk.push_str(&format!("\x1b[2J\x1b[H{prompt}{}", sess.line_buf));
                    }
                    '\t' => {
                        let cwd_clone = sess.cwd.clone();
                        if let Some(addition) = complete_tab_input(&cwd_clone, &mut sess.line_buf) {
                            out_chunk.push_str(&addition);
                        }
                    }
                    c if !c.is_control() => {
                        sess.line_buf.push(c);
                        out_chunk.push(c);
                    }
                    _ => {}
                }
            }

            if !out_chunk.is_empty() {
                out_cb(session_id, out_chunk);
            }
            if let Some((cwd, initial_root, args)) = async_task {
                spawn_async_git_task(session_arc.clone(), cwd, initial_root, args);
            }
            if let Some(exit_cb) = exit_cb_to_call.take() {
                if let Ok(mut map) = self.sessions.lock() {
                    map.remove(session_id);
                }
                exit_cb(session_id, 0);
                break;
            }
        }

        Ok(())
    }

    pub fn resize(&self, _session_id: &str, _cols: u16, _rows: u16) -> Result<(), String> {
        Ok(())
    }

    pub fn kill(&self, session_id: &str) -> Result<(), String> {
        if let Ok(mut map) = self.sessions.lock() {
            map.remove(session_id);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    fn make_temp_dir(label: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("houxue-test-shell-{label}-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn parses_command_lines_with_quotes_chinese_and_escapes() {
        assert_eq!(
            parse_command_line(r#"git commit -m "新增 中文 笔记""#).unwrap(),
            vec!["git", "commit", "-m", "新增 中文 笔记"]
        );
        assert_eq!(
            parse_command_line("cat 'my notes/01.md'").unwrap(),
            vec!["cat", "my notes/01.md"]
        );
        assert_eq!(
            parse_command_line(r#"echo hello\ world"#).unwrap(),
            vec!["echo", "hello world"]
        );
        assert!(parse_command_line(r#"echo "unclosed"#).is_err());
    }

    #[test]
    fn executes_full_workspace_file_command_workflow() {
        let root = make_temp_dir("files");
        let mut cwd = root.clone();

        // mkdir -p & cd
        execute_sync_command(&mut cwd, &root, "mkdir -p docs/sub").unwrap();
        execute_sync_command(&mut cwd, &root, "cd docs/sub").unwrap();
        assert_eq!(cwd, root.join("docs").join("sub"));

        // touch & write & cat
        execute_sync_command(&mut cwd, &root, "touch note.md").unwrap();
        fs::write(cwd.join("note.md"), "第一行 Houxue\n第二行 hello\n").unwrap();
        let ls_out = execute_sync_command(&mut cwd, &root, "ls").unwrap();
        assert_eq!(ls_out, SyncCmdOutcome::Output("note.md".to_string()));

        let cat_out = execute_sync_command(&mut cwd, &root, "cat note.md").unwrap();
        assert_eq!(
            cat_out,
            SyncCmdOutcome::Output("第一行 Houxue\n第二行 hello\n".to_string())
        );

        // cp, mv, grep, find
        execute_sync_command(&mut cwd, &root, "cp note.md copy.md").unwrap();
        execute_sync_command(&mut cwd, &root, "mv copy.md renamed.md").unwrap();

        let SyncCmdOutcome::Output(grep_out) =
            execute_sync_command(&mut cwd, &root, "grep -i houxue .").unwrap()
        else {
            panic!("expected grep output");
        };
        assert!(grep_out.contains("note.md"));
        assert!(grep_out.contains("renamed.md"));

        execute_sync_command(&mut cwd, &root, "cd ~").unwrap();
        assert_eq!(cwd, root);

        let SyncCmdOutcome::Output(find_out) =
            execute_sync_command(&mut cwd, &root, "find . renamed").unwrap()
        else {
            panic!("expected find output");
        };
        assert!(find_out.contains("docs/sub/renamed.md"));

        // rm -r
        execute_sync_command(&mut cwd, &root, "rm -r docs").unwrap();
        assert!(!root.join("docs").exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn interactive_keystrokes_handle_backspace_ctrl_c_history_and_exit() {
        let root = make_temp_dir("keys");
        let mgr = WorkspaceShellManager::default();
        let outputs = Arc::new(Mutex::new(String::new()));
        let exited = Arc::new(Mutex::new(None::<i32>));

        let out_ref = outputs.clone();
        let exit_ref = exited.clone();
        let id = mgr
            .spawn_with_callbacks(
                "sh",
                &root.to_string_lossy(),
                80,
                24,
                move |_, chunk| {
                    if let Ok(mut buf) = out_ref.lock() {
                        buf.push_str(&chunk);
                    }
                },
                move |_, code| {
                    if let Ok(mut e) = exit_ref.lock() {
                        *e = Some(code);
                    }
                },
            )
            .unwrap();
        assert_eq!(mgr.active_count(), 1);

        // Type with backspace: "echox\x7f hi\r" -> runs "echo hi"
        mgr.write(&id, "echox\x7f hi\r").unwrap();
        assert!(outputs.lock().unwrap().contains("hi\r\n"));

        // Ctrl+C clears line without executing
        mgr.write(&id, "rm -rf \x03").unwrap();
        assert!(outputs.lock().unwrap().contains("^C\r\n"));

        // Up arrow recalls "echo hi", then Enter executes it again
        outputs.lock().unwrap().clear();
        mgr.write(&id, "\x1b[A\r").unwrap();
        assert!(outputs.lock().unwrap().contains("hi\r\n"));

        // exit triggers on_exit and removes session
        mgr.write(&id, "exit\r").unwrap();
        assert_eq!(*exited.lock().unwrap(), Some(0));
        assert_eq!(mgr.active_count(), 0);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn runs_git_workflow_inside_workspace_shell() {
        let root = make_temp_dir("git");
        let mgr = WorkspaceShellManager::default();
        let outputs = Arc::new(Mutex::new(String::new()));
        let out_ref = outputs.clone();

        let id = mgr
            .spawn_with_callbacks(
                "sh",
                &root.to_string_lossy(),
                80,
                24,
                move |_, chunk| {
                    if let Ok(mut buf) = out_ref.lock() {
                        buf.push_str(&chunk);
                    }
                },
                |_, _| {},
            )
            .unwrap();

        let wait_for = |needle: &str| {
            let deadline = Instant::now() + Duration::from_secs(10);
            while Instant::now() < deadline {
                if outputs.lock().unwrap().contains(needle) {
                    return;
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            panic!(
                "timed out waiting for '{needle}' in shell output:\n{}",
                outputs.lock().unwrap()
            );
        };

        mgr.write(&id, "git init\r").unwrap();
        wait_for("Initialized empty Git repository");

        // Configure local git identity for commit
        std::process::Command::new("git")
            .args(["config", "user.email", "houxue@example.com"])
            .current_dir(&root)
            .output()
            .unwrap();
        std::process::Command::new("git")
            .args(["config", "user.name", "Houxue Shell"])
            .current_dir(&root)
            .output()
            .unwrap();

        fs::write(root.join("README.md"), "# Hello\n").unwrap();
        outputs.lock().unwrap().clear();
        mgr.write(&id, "git status\r").unwrap();
        wait_for("README.md");

        outputs.lock().unwrap().clear();
        mgr.write(&id, "git add .\r").unwrap();
        wait_for("houxue");

        outputs.lock().unwrap().clear();
        mgr.write(&id, "git commit -m \"init commit\"\r").unwrap();
        wait_for("houxue");

        outputs.lock().unwrap().clear();
        mgr.write(&id, "git log -n 5\r").unwrap();
        wait_for("init commit");

        mgr.kill_all();
        let _ = fs::remove_dir_all(&root);
    }
}
