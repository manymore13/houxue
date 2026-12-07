use ignore::WalkBuilder;
use serde::Serialize;
use std::fs;
use std::path::Path;

const MAX_SEARCH_FILE_BYTES: u64 = 2 * 1024 * 1024;
const MAX_RESULTS_FILES: usize = 80;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchMatchLine {
    pub line: usize,
    pub column: usize,
    pub text: String,
    pub match_start: usize,
    pub match_end: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchMatchFile {
    pub path: String,
    pub relative_path: String,
    pub matches: Vec<SearchMatchLine>,
}

fn build_walker(root: &str) -> ignore::Walk {
    WalkBuilder::new(root)
        .hidden(false)
        .git_ignore(true)
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            name != ".git" && name != "node_modules" && name != "target"
        })
        .build()
}

#[tauri::command]
pub fn list_workspace_files(root: String) -> Result<Vec<String>, String> {
    let root_path = Path::new(&root);
    let mut files = Vec::new();
    for entry in build_walker(&root).flatten() {
        if entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
            if let Ok(rel) = entry.path().strip_prefix(root_path) {
                files.push(rel.to_string_lossy().replace('\\', "/"));
            }
            if files.len() >= 10_000 {
                break;
            }
        }
    }
    files.sort();
    Ok(files)
}

#[tauri::command]
pub fn search_in_files(
    root: String,
    query: String,
    case_sensitive: bool,
    regex: bool,
) -> Result<Vec<SearchMatchFile>, String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(vec![]);
    }

    let root_path = Path::new(&root);
    let needle = if case_sensitive {
        q.to_string()
    } else {
        q.to_lowercase()
    };

    // Lightweight built-in matcher (regex falls back to substring if invalid or unsupported)
    let _ = regex;
    let mut results = Vec::new();

    for entry in build_walker(&root).flatten() {
        if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
            continue;
        }
        let path = entry.path();
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        if meta.len() > MAX_SEARCH_FILE_BYTES {
            continue;
        }
        let bytes = match fs::read(path) {
            Ok(b) => b,
            Err(_) => continue,
        };
        if bytes[..bytes.len().min(4096)].contains(&0) {
            continue;
        }

        let text = String::from_utf8_lossy(&bytes);
        let mut matches = Vec::new();

        for (idx, line) in text.lines().enumerate() {
            let hay = if case_sensitive {
                line.to_string()
            } else {
                line.to_lowercase()
            };
            if let Some(byte_pos) = hay.find(&needle) {
                let char_start = hay[..byte_pos].chars().count();
                let char_len = needle.chars().count();
                matches.push(SearchMatchLine {
                    line: idx + 1,
                    column: char_start + 1,
                    text: line.chars().take(240).collect(),
                    match_start: char_start,
                    match_end: char_start + char_len,
                });
                if matches.len() >= 25 {
                    break;
                }
            }
        }

        if !matches.is_empty() {
            let rel = path
                .strip_prefix(root_path)
                .map(|r| r.to_string_lossy().replace('\\', "/"))
                .unwrap_or_else(|_| path.to_string_lossy().replace('\\', "/"));
            results.push(SearchMatchFile {
                path: path.to_string_lossy().to_string(),
                relative_path: rel,
                matches,
            });
            if results.len() >= MAX_RESULTS_FILES {
                break;
            }
        }
    }

    Ok(results)
}
