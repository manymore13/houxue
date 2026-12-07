use ignore::WalkBuilder;
use regex::RegexBuilder;
use serde::Serialize;
use std::fs;
use std::path::Path;

const MAX_SEARCH_FILE_BYTES: u64 = 2 * 1024 * 1024;
const BINARY_PROBE_BYTES: usize = 8192;
const MAX_RESULTS_FILES: usize = 80;
const MAX_REGEX_SIZE_BYTES: usize = 2 * 1024 * 1024;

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
        .follow_links(false)
        .filter_entry(|e| {
            if e.depth() == 0 {
                return true;
            }
            let name = e.file_name().to_string_lossy();
            !matches!(
                name.as_ref(),
                ".git" | "node_modules" | "target" | "dist" | ".vite"
            )
        })
        .build()
}

#[tauri::command]
pub fn list_workspace_files(root: String) -> Result<Vec<String>, String> {
    let root_path = Path::new(&root);
    if !root_path.is_dir() {
        return Ok(vec![]);
    }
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
    if !root_path.is_dir() {
        return Ok(vec![]);
    }

    let compiled_regex = if regex {
        Some(
            RegexBuilder::new(q)
                .case_insensitive(!case_sensitive)
                .size_limit(MAX_REGEX_SIZE_BYTES)
                .build()
                .map_err(|e| format!("正则表达式无效: {e}"))?,
        )
    } else {
        None
    };

    let needle = if case_sensitive {
        q.to_string()
    } else {
        q.to_lowercase()
    };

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
        if bytes[..bytes.len().min(BINARY_PROBE_BYTES)].contains(&0) {
            continue;
        }

        let text = String::from_utf8_lossy(&bytes);
        let mut matches = Vec::new();

        for (idx, line) in text.lines().enumerate() {
            let found = if let Some(ref re) = compiled_regex {
                re.find(line).map(|m| {
                    let char_start = line[..m.start()].chars().count();
                    let char_len = line[m.start()..m.end()].chars().count();
                    (char_start, char_len)
                })
            } else {
                let hay = if case_sensitive {
                    line.to_string()
                } else {
                    line.to_lowercase()
                };
                hay.find(&needle).map(|byte_pos| {
                    let char_start = hay[..byte_pos].chars().count();
                    let char_len = needle.chars().count();
                    (char_start, char_len)
                })
            };

            if let Some((char_start, char_len)) = found {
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use uuid::Uuid;

    fn make_temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("ider-test-search-{label}-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn skips_binary_large_and_ignored_dirs_and_supports_regex() {
        let root = make_temp_dir("core");
        let root_str = root.to_string_lossy().to_string();

        // Normal Chinese markdown file
        fs::create_dir_all(root.join("中文目录")).unwrap();
        fs::write(
            root.join("中文目录").join("笔记 01.md"),
            "第一行\nHello IDER-2026 世界\n",
        )
        .unwrap();

        // Binary file with null byte in first 8KB
        let mut bin_data = b"IDER-2026".to_vec();
        bin_data.push(0);
        bin_data.extend_from_slice(b"binary payload");
        fs::write(root.join("sample.bin"), bin_data).unwrap();

        // Large file > 2MB
        let mut large_data = "IDER-2026\n".as_bytes().to_vec();
        large_data.resize((MAX_SEARCH_FILE_BYTES as usize) + 1024, b'a');
        fs::write(root.join("huge.txt"), large_data).unwrap();

        // Ignored node_modules directory
        fs::create_dir_all(root.join("node_modules").join("pkg")).unwrap();
        fs::write(
            root.join("node_modules").join("pkg").join("index.js"),
            "const x = 'IDER-2026';",
        )
        .unwrap();

        // List workspace files should exclude node_modules
        let files = list_workspace_files(root_str.clone()).unwrap();
        assert!(files.iter().any(|f| f == "中文目录/笔记 01.md"));
        assert!(!files.iter().any(|f| f.contains("node_modules")));

        // Literal case-insensitive search should match only the markdown file
        let res = search_in_files(root_str.clone(), "ider-2026".to_string(), false, false).unwrap();
        assert_eq!(res.len(), 1);
        assert_eq!(res[0].relative_path, "中文目录/笔记 01.md");
        assert_eq!(res[0].matches[0].line, 2);

        // Regex search
        let re_res =
            search_in_files(root_str.clone(), r"IDER-\d{4}".to_string(), true, true).unwrap();
        assert_eq!(re_res.len(), 1);
        assert_eq!(re_res[0].matches[0].match_start, 6);
        assert_eq!(re_res[0].matches[0].match_end, 15);

        // Invalid regex returns clean Err
        let err = search_in_files(root_str, "[unclosed".to_string(), false, true);
        assert!(err.is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn root_named_target_is_still_indexed() {
        let base = make_temp_dir("named");
        let root = base.join("target");
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("readme.md"), "hello").unwrap();

        let files = list_workspace_files(root.to_string_lossy().to_string()).unwrap();
        assert_eq!(files, vec!["readme.md".to_string()]);

        let _ = fs::remove_dir_all(&base);
    }
}
