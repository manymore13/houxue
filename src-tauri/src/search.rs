use ignore::{WalkBuilder, WalkState};
use regex::RegexBuilder;
use serde::Serialize;
use std::collections::HashMap;
use std::fs::File;
use std::io::{BufReader, Read};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::Instant;

const DEFAULT_MAX_SEARCH_FILE_BYTES: u64 = 10 * 1024 * 1024; // 10 MB
const BINARY_PROBE_BYTES: usize = 8192;
const MAX_INDEX_FILES: usize = 100_000;
const MAX_RESULTS_FILES: usize = 200;
const MAX_MATCHES_PER_FILE: usize = 50;
const MAX_TOTAL_MATCHES: usize = 2000;
const MAX_REGEX_SIZE_BYTES: usize = 2 * 1024 * 1024;
const MAX_STREAM_LINE_BYTES: usize = 64 * 1024; // 64 KB cap per scanned line

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchMatchLine {
    pub line: usize,
    pub column: usize,
    pub text: String,
    pub match_start: usize,
    pub match_end: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchMatchFile {
    pub path: String,
    pub relative_path: String,
    pub matches: Vec<SearchMatchLine>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResponse {
    pub files: Vec<SearchMatchFile>,
    pub total_matches: usize,
    pub truncated: bool,
    pub skipped_large_files: usize,
    pub cancelled: bool,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickOpenItem {
    pub relative_path: String,
    pub score: f64,
    pub match_indices: Vec<usize>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickOpenSearchResult {
    pub items: Vec<QuickOpenItem>,
    pub total_indexed: usize,
    pub truncated: bool,
    pub jump_line: Option<usize>,
}

#[derive(Debug, Clone)]
struct IndexedFile {
    rel_path: String,
    rel_lower: String,
    file_name: String,
    file_name_lower: String,
    name_char_offset: usize,
}

#[derive(Default)]
struct WorkspaceIndexData {
    root: Option<String>,
    files: Arc<Vec<IndexedFile>>,
    truncated: bool,
}

#[derive(Default)]
pub struct WorkspaceIndexState {
    inner: RwLock<WorkspaceIndexData>,
}

#[derive(Default)]
pub struct SearchCancelState {
    current_search_id: AtomicU64,
}

fn normalize_root_key(root: &str) -> String {
    let trimmed = root.trim_end_matches(|c| c == '\\' || c == '/');
    #[cfg(target_os = "windows")]
    {
        trimmed.replace('/', "\\").to_lowercase()
    }
    #[cfg(not(target_os = "windows"))]
    {
        trimmed.to_string()
    }
}

fn worker_threads() -> usize {
    std::thread::available_parallelism()
        .map(|n| n.get().clamp(2, 8))
        .unwrap_or(4)
}

fn make_walk_builder(root: &str) -> WalkBuilder {
    let mut wb = WalkBuilder::new(root);
    wb.hidden(false)
        .git_ignore(true)
        .follow_links(false)
        .threads(worker_threads())
        .filter_entry(|e| {
            if e.depth() == 0 {
                return true;
            }
            let name = e.file_name().to_string_lossy();
            !matches!(
                name.as_ref(),
                ".git" | "node_modules" | "target" | "dist" | ".vite"
            )
        });
    wb
}

struct BatchFlusher {
    batch: Vec<String>,
    target: Arc<Mutex<Vec<String>>>,
}

impl Drop for BatchFlusher {
    fn drop(&mut self) {
        if !self.batch.is_empty() {
            if let Ok(mut g) = self.target.lock() {
                g.append(&mut self.batch);
            }
        }
    }
}

fn scan_workspace_index(root: &str) -> (Vec<IndexedFile>, bool) {
    let root_path = Path::new(root);
    if !root_path.is_dir() {
        return (vec![], false);
    }

    let collected: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::with_capacity(1024)));
    let count = Arc::new(AtomicUsize::new(0));
    let truncated = Arc::new(AtomicBool::new(false));
    let root_owned = root_path.to_path_buf();

    make_walk_builder(root).build_parallel().run(|| {
        let count = count.clone();
        let truncated = truncated.clone();
        let root_owned = root_owned.clone();
        let mut flusher = BatchFlusher {
            batch: Vec::with_capacity(128),
            target: collected.clone(),
        };

        Box::new(move |entry_res| {
            if truncated.load(Ordering::Relaxed) {
                return WalkState::Quit;
            }
            if let Ok(entry) = entry_res {
                if entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
                    if let Ok(rel) = entry.path().strip_prefix(&root_owned) {
                        let prev = count.fetch_add(1, Ordering::Relaxed);
                        if prev >= MAX_INDEX_FILES {
                            truncated.store(true, Ordering::Relaxed);
                            return WalkState::Quit;
                        }
                        flusher.batch.push(rel.to_string_lossy().replace('\\', "/"));
                        if flusher.batch.len() >= 128 {
                            if let Ok(mut guard) = flusher.target.lock() {
                                guard.append(&mut flusher.batch);
                            }
                        }
                    }
                }
            }
            WalkState::Continue
        })
    });

    let mut raw_paths = match collected.lock() {
        Ok(mut g) => std::mem::take(&mut *g),
        Err(_) => vec![],
    };
    raw_paths.sort();

    let indexed: Vec<IndexedFile> = raw_paths
        .into_iter()
        .map(|rel_path| {
            let rel_lower = rel_path.to_lowercase();
            let file_name = rel_path
                .rsplit('/')
                .next()
                .unwrap_or(&rel_path)
                .to_string();
            let file_name_lower = file_name.to_lowercase();
            let name_char_offset = rel_path.chars().count() - file_name.chars().count();
            IndexedFile {
                rel_path,
                rel_lower,
                file_name,
                file_name_lower,
                name_char_offset,
            }
        })
        .collect();

    (indexed, truncated.load(Ordering::Relaxed))
}

impl WorkspaceIndexState {
    pub fn refresh(&self, root: &str) -> (usize, bool) {
        let key = normalize_root_key(root);
        let (files, truncated) = scan_workspace_index(root);
        let total = files.len();
        if let Ok(mut g) = self.inner.write() {
            g.root = Some(key);
            g.files = Arc::new(files);
            g.truncated = truncated;
        }
        (total, truncated)
    }

    fn get_or_build(&self, root: &str) -> (Arc<Vec<IndexedFile>>, bool) {
        let key = normalize_root_key(root);
        if let Ok(g) = self.inner.read() {
            if g.root.as_deref() == Some(key.as_str()) {
                return (g.files.clone(), g.truncated);
            }
        }
        let (files, truncated) = scan_workspace_index(root);
        let arc_files = Arc::new(files);
        if let Ok(mut g) = self.inner.write() {
            g.root = Some(key);
            g.files = arc_files.clone();
            g.truncated = truncated;
        }
        (arc_files, truncated)
    }
}

/// Parses optional `:line` suffix like `CodeMirrorEditor.tsx:120` -> `("CodeMirrorEditor.tsx", Some(120))`
fn split_query_and_line(raw: &str) -> (&str, Option<usize>) {
    let trimmed = raw.trim();
    if let Some((left, right)) = trimmed.rsplit_once(':') {
        if !right.is_empty() && right.chars().all(|c| c.is_ascii_digit()) {
            if let Ok(line) = right.parse::<usize>() {
                if line > 0 {
                    return (left.trim(), Some(line));
                }
            }
        }
    }
    (trimmed, None)
}

/// Scores a single query token against `target_chars` (with original casing in `orig_chars`).
/// Returns `(score, matched_char_indices)` or `None` if token is not a subsequence.
fn fuzzy_match_token(
    q_chars: &[char],
    target_lower: &[char],
    target_orig: &[char],
) -> Option<(f64, Vec<usize>)> {
    if q_chars.is_empty() {
        return Some((0.0, vec![]));
    }
    let mut indices = Vec::with_capacity(q_chars.len());
    let mut qi = 0usize;
    let mut score = 0.0f64;

    for ti in 0..target_lower.len() {
        if qi >= q_chars.len() {
            break;
        }
        if target_lower[ti] == q_chars[qi] {
            indices.push(ti);
            let is_boundary = ti == 0
                || matches!(target_orig[ti - 1], '/' | '\\' | '-' | '_' | '.' | ' ')
                || (target_orig[ti].is_uppercase()
                    && ti > 0
                    && target_orig[ti - 1].is_lowercase());
            if is_boundary {
                score += 12.0;
            }
            if indices.len() > 1 && indices[indices.len() - 1] == indices[indices.len() - 2] + 1 {
                score += 8.0;
            }
            qi += 1;
        }
    }
    if qi < q_chars.len() {
        return None;
    }
    // Bonus for compact match span
    if let (Some(&first), Some(&last)) = (indices.first(), indices.last()) {
        let span = (last - first + 1) as f64;
        score += (q_chars.len() as f64 / span) * 15.0;
    }
    Some((score, indices))
}

/// Checks if `q_chars` matches CamelCase/boundary initials of `file_name` (e.g. `CME` -> `CodeMirrorEditor.tsx`).
fn match_camel_acronym(
    q_chars: &[char],
    name_lower: &[char],
    name_orig: &[char],
) -> Option<(f64, Vec<usize>)> {
    if q_chars.len() < 2 {
        return None;
    }
    let mut indices = Vec::with_capacity(q_chars.len());
    let mut qi = 0usize;
    for ti in 0..name_orig.len() {
        if qi >= q_chars.len() {
            break;
        }
        let is_word_start = ti == 0
            || matches!(name_orig[ti - 1], '-' | '_' | '.' | ' ')
            || (name_orig[ti].is_uppercase() && ti > 0 && !name_orig[ti - 1].is_uppercase());
        if is_word_start && name_lower[ti] == q_chars[qi] {
            indices.push(ti);
            qi += 1;
        }
    }
    if qi == q_chars.len() {
        Some((95.0, indices))
    } else {
        None
    }
}

fn score_file_for_tokens(file: &IndexedFile, tokens: &[String]) -> Option<(f64, Vec<usize>)> {
    if tokens.is_empty() {
        return Some((0.0, vec![]));
    }

    let name_lower: Vec<char> = file.file_name_lower.chars().collect();
    let name_orig: Vec<char> = file.file_name.chars().collect();
    let rel_lower: Vec<char> = file.rel_lower.chars().collect();
    let rel_orig: Vec<char> = file.rel_path.chars().collect();

    let mut total_score = 0.0f64;
    let mut all_indices: Vec<usize> = Vec::new();

    for tok in tokens {
        let q_chars: Vec<char> = tok.chars().collect();
        let has_slash = tok.contains('/');

        if !has_slash {
            // 1. Exact filename match
            if file.file_name_lower == *tok {
                total_score += 220.0;
                for i in 0..name_lower.len() {
                    all_indices.push(file.name_char_offset + i);
                }
                continue;
            }
            // 2. Filename prefix match
            if file.file_name_lower.starts_with(tok.as_str()) {
                total_score += 140.0;
                for i in 0..q_chars.len() {
                    all_indices.push(file.name_char_offset + i);
                }
                continue;
            }
            // 3. CamelCase / boundary acronym match on filename
            if let Some((sc, idxs)) = match_camel_acronym(&q_chars, &name_lower, &name_orig) {
                total_score += sc;
                all_indices.extend(idxs.into_iter().map(|i| file.name_char_offset + i));
                continue;
            }
            // 4. Filename contiguous substring match
            if let Some(byte_pos) = file.file_name_lower.find(tok.as_str()) {
                let char_pos = file.file_name_lower[..byte_pos].chars().count();
                total_score += 85.0 - (char_pos as f64) * 0.5;
                for i in 0..q_chars.len() {
                    all_indices.push(file.name_char_offset + char_pos + i);
                }
                continue;
            }
            // 5. Filename fuzzy match
            if let Some((sc, idxs)) = fuzzy_match_token(&q_chars, &name_lower, &name_orig) {
                total_score += 45.0 + sc;
                all_indices.extend(idxs.into_iter().map(|i| file.name_char_offset + i));
                continue;
            }
        }

        // 6. Full relative path fuzzy match
        if let Some((sc, idxs)) = fuzzy_match_token(&q_chars, &rel_lower, &rel_orig) {
            total_score += 10.0 + sc * 0.6;
            all_indices.extend(idxs);
        } else {
            return None;
        }
    }

    // Prefer shorter paths slightly on ties
    total_score -= (file.rel_path.len() as f64) * 0.08;
    all_indices.sort_unstable();
    all_indices.dedup();
    Some((total_score, all_indices))
}

pub fn search_workspace_files_sync(
    index_state: &WorkspaceIndexState,
    root: &str,
    query: &str,
    limit: usize,
    recent_files: &[String],
) -> QuickOpenSearchResult {
    let (files, truncated) = index_state.get_or_build(root);
    let total_indexed = files.len();
    let (query_part, jump_line) = split_query_and_line(query);
    let tokens: Vec<String> = query_part
        .split_whitespace()
        .map(|t| t.to_lowercase())
        .filter(|t| !t.is_empty())
        .collect();

    let recent_boost: HashMap<&str, f64> = recent_files
        .iter()
        .enumerate()
        .map(|(idx, r)| (r.as_str(), (150 - (idx as i32 * 5)).max(10) as f64))
        .collect();

    let mut ranked: Vec<QuickOpenItem> = Vec::new();
    for f in files.iter() {
        if let Some((base_score, match_indices)) = score_file_for_tokens(f, &tokens) {
            let boost = recent_boost.get(f.rel_path.as_str()).copied().unwrap_or(0.0);
            ranked.push(QuickOpenItem {
                relative_path: f.rel_path.clone(),
                score: base_score + boost,
                match_indices,
            });
        }
    }

    ranked.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.relative_path.cmp(&b.relative_path))
    });
    ranked.truncate(limit.clamp(1, 200));

    QuickOpenSearchResult {
        items: ranked,
        total_indexed,
        truncated,
        jump_line,
    }
}

/// Simple glob matcher supporting `*` and `?` (case-insensitive).
fn glob_match(pattern: &str, text: &str) -> bool {
    let p: Vec<char> = pattern.to_lowercase().chars().collect();
    let t: Vec<char> = text.to_lowercase().chars().collect();
    let (mut pi, mut ti) = (0usize, 0usize);
    let (mut star_pi, mut star_ti) = (None::<usize>, 0usize);

    while ti < t.len() {
        if pi < p.len() && (p[pi] == '?' || p[pi] == t[ti]) {
            pi += 1;
            ti += 1;
        } else if pi < p.len() && p[pi] == '*' {
            star_pi = Some(pi);
            pi += 1;
            star_ti = ti;
        } else if let Some(sp) = star_pi {
            pi = sp + 1;
            star_ti += 1;
            ti = star_ti;
        } else {
            return false;
        }
    }
    while pi < p.len() && p[pi] == '*' {
        pi += 1;
    }
    pi == p.len()
}

struct FileMaskFilter {
    includes: Vec<String>,
    excludes: Vec<String>,
}

impl FileMaskFilter {
    fn parse(mask: Option<&str>) -> Self {
        let mut includes = Vec::new();
        let mut excludes = Vec::new();
        if let Some(raw) = mask {
            for part in raw.split(|c| c == ',' || c == ';') {
                let trimmed = part.trim();
                if trimmed.is_empty() {
                    continue;
                }
                if let Some(neg) = trimmed.strip_prefix('!') {
                    let clean = neg.trim();
                    if !clean.is_empty() {
                        excludes.push(clean.to_string());
                    }
                } else {
                    includes.push(trimmed.to_string());
                }
            }
        }
        Self { includes, excludes }
    }

    fn matches(&self, rel_path: &str) -> bool {
        let file_name = rel_path.rsplit('/').next().unwrap_or(rel_path);
        for ex in &self.excludes {
            let target = if ex.contains('/') { rel_path } else { file_name };
            if glob_match(ex, target) {
                return false;
            }
        }
        if self.includes.is_empty() {
            return true;
        }
        self.includes.iter().any(|inc| {
            let target = if inc.contains('/') { rel_path } else { file_name };
            glob_match(inc, target)
        })
    }
}

/// Streams a file line-by-line with bounded memory (never reads whole file into RAM).
fn search_single_file_streaming(
    path: &Path,
    re: &regex::Regex,
    cancel_state: &SearchCancelState,
    search_id: u64,
) -> Option<Vec<SearchMatchLine>> {
    let mut file = File::open(path).ok()?;
    let mut probe = [0u8; BINARY_PROBE_BYTES];
    let probe_n = file.read(&mut probe).ok()?;
    if probe[..probe_n].contains(&0) {
        return None;
    }

    let mut reader = BufReader::with_capacity(64 * 1024, file);
    let mut chunk = [0u8; 16 * 1024];
    let mut line_buf: Vec<u8> = Vec::with_capacity(512);
    let mut matches: Vec<SearchMatchLine> = Vec::new();
    let mut line_no: usize = 1;
    let mut line_truncated = false;

    let process_bytes = |data: &[u8],
                             line_buf: &mut Vec<u8>,
                             line_no: &mut usize,
                             line_truncated: &mut bool,
                             matches: &mut Vec<SearchMatchLine>|
     -> bool {
        for &b in data {
            if b == b'\n' {
                if line_buf.last() == Some(&b'\r') {
                    line_buf.pop();
                }
                let line_str = String::from_utf8_lossy(line_buf);
                if let Some(m) = re.find(&line_str) {
                    let char_start = line_str[..m.start()].chars().count();
                    let char_len = line_str[m.start()..m.end()].chars().count();
                    matches.push(SearchMatchLine {
                        line: *line_no,
                        column: char_start + 1,
                        text: line_str.chars().take(240).collect(),
                        match_start: char_start,
                        match_end: char_start + char_len,
                    });
                    if matches.len() >= MAX_MATCHES_PER_FILE {
                        return false;
                    }
                }
                line_buf.clear();
                *line_truncated = false;
                *line_no += 1;
            } else if !*line_truncated {
                if line_buf.len() < MAX_STREAM_LINE_BYTES {
                    line_buf.push(b);
                } else {
                    *line_truncated = true;
                }
            }
        }
        true
    };

    if !process_bytes(
        &probe[..probe_n],
        &mut line_buf,
        &mut line_no,
        &mut line_truncated,
        &mut matches,
    ) {
        return Some(matches);
    }

    let mut chunks_read = 0usize;
    loop {
        if chunks_read % 16 == 0
            && search_id > 0
            && cancel_state.current_search_id.load(Ordering::Relaxed) != search_id
        {
            return None;
        }
        let n = match reader.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => n,
            Err(_) => break,
        };
        chunks_read += 1;
        if !process_bytes(
            &chunk[..n],
            &mut line_buf,
            &mut line_no,
            &mut line_truncated,
            &mut matches,
        ) {
            return Some(matches);
        }
    }

    // Handle trailing line without newline
    if !line_buf.is_empty() && matches.len() < MAX_MATCHES_PER_FILE {
        if line_buf.last() == Some(&b'\r') {
            line_buf.pop();
        }
        let line_str = String::from_utf8_lossy(&line_buf);
        if let Some(m) = re.find(&line_str) {
            let char_start = line_str[..m.start()].chars().count();
            let char_len = line_str[m.start()..m.end()].chars().count();
            matches.push(SearchMatchLine {
                line: line_no,
                column: char_start + 1,
                text: line_str.chars().take(240).collect(),
                match_start: char_start,
                match_end: char_start + char_len,
            });
        }
    }

    Some(matches)
}

pub fn search_in_files_sync(
    root: &str,
    query: &str,
    case_sensitive: bool,
    use_regex: bool,
    whole_word: bool,
    file_mask: Option<&str>,
    include_large_files: bool,
    cancel_state: &SearchCancelState,
    search_id: u64,
) -> Result<SearchResponse, String> {
    let started = Instant::now();
    let q = query.trim();
    if q.is_empty() {
        return Ok(SearchResponse {
            files: vec![],
            total_matches: 0,
            truncated: false,
            skipped_large_files: 0,
            cancelled: false,
            elapsed_ms: 0,
        });
    }

    let root_path = Path::new(root);
    if !root_path.is_dir() {
        return Ok(SearchResponse {
            files: vec![],
            total_matches: 0,
            truncated: false,
            skipped_large_files: 0,
            cancelled: false,
            elapsed_ms: 0,
        });
    }

    let base_pattern = if use_regex {
        q.to_string()
    } else {
        regex::escape(q)
    };
    let final_pattern = if whole_word {
        format!(r"\b(?:{base_pattern})\b")
    } else {
        base_pattern
    };

    let compiled_regex = Arc::new(
        RegexBuilder::new(&final_pattern)
            .case_insensitive(!case_sensitive)
            .size_limit(MAX_REGEX_SIZE_BYTES)
            .build()
            .map_err(|e| format!("正则表达式无效: {e}"))?,
    );

    let mask_filter = Arc::new(FileMaskFilter::parse(file_mask));
    let results: Arc<Mutex<Vec<SearchMatchFile>>> = Arc::new(Mutex::new(Vec::new()));
    let total_matches = Arc::new(AtomicUsize::new(0));
    let matched_files = Arc::new(AtomicUsize::new(0));
    let skipped_large = Arc::new(AtomicUsize::new(0));
    let truncated = Arc::new(AtomicBool::new(false));
    let cancelled = Arc::new(AtomicBool::new(false));
    let root_owned = root_path.to_path_buf();

    // Parallel walk with immediate cancellation and result limits
    make_walk_builder(root).build_parallel().run(|| {
        let compiled_regex = compiled_regex.clone();
        let mask_filter = mask_filter.clone();
        let results = results.clone();
        let total_matches = total_matches.clone();
        let matched_files = matched_files.clone();
        let skipped_large = skipped_large.clone();
        let truncated = truncated.clone();
        let cancelled = cancelled.clone();
        let root_owned = root_owned.clone();

        Box::new(move |entry_res| {
            if search_id > 0 && cancel_state.current_search_id.load(Ordering::Relaxed) != search_id
            {
                cancelled.store(true, Ordering::Relaxed);
                return WalkState::Quit;
            }
            if truncated.load(Ordering::Relaxed) {
                return WalkState::Quit;
            }

            let entry = match entry_res {
                Ok(e) => e,
                Err(_) => return WalkState::Continue,
            };
            if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
                return WalkState::Continue;
            }
            let path = entry.path();
            let rel = path
                .strip_prefix(&root_owned)
                .map(|r| r.to_string_lossy().replace('\\', "/"))
                .unwrap_or_else(|_| path.to_string_lossy().replace('\\', "/"));

            if !mask_filter.matches(&rel) {
                return WalkState::Continue;
            }

            let meta = match entry.metadata() {
                Ok(m) => m,
                Err(_) => return WalkState::Continue,
            };
            if !include_large_files && meta.len() > DEFAULT_MAX_SEARCH_FILE_BYTES {
                skipped_large.fetch_add(1, Ordering::Relaxed);
                return WalkState::Continue;
            }

            if let Some(matches) =
                search_single_file_streaming(path, &compiled_regex, cancel_state, search_id)
            {
                if !matches.is_empty() {
                    let added = matches.len();
                    let prev_files = matched_files.fetch_add(1, Ordering::Relaxed);
                    let prev_total = total_matches.fetch_add(added, Ordering::Relaxed);
                    if prev_files >= MAX_RESULTS_FILES || prev_total >= MAX_TOTAL_MATCHES {
                        truncated.store(true, Ordering::Relaxed);
                        return WalkState::Quit;
                    }
                    if let Ok(mut guard) = results.lock() {
                        guard.push(SearchMatchFile {
                            path: path.to_string_lossy().to_string(),
                            relative_path: rel,
                            matches,
                        });
                    }
                }
            }
            WalkState::Continue
        })
    });

    if cancelled.load(Ordering::Relaxed) {
        return Ok(SearchResponse {
            files: vec![],
            total_matches: 0,
            truncated: false,
            skipped_large_files: 0,
            cancelled: true,
            elapsed_ms: started.elapsed().as_millis() as u64,
        });
    }

    let mut out_files = match results.lock() {
        Ok(mut g) => std::mem::take(&mut *g),
        Err(_) => vec![],
    };
    out_files.sort_by(|a, b| a.relative_path.cmp(&b.relative_path));
    let actual_total: usize = out_files.iter().map(|f| f.matches.len()).sum();

    Ok(SearchResponse {
        files: out_files,
        total_matches: actual_total,
        truncated: truncated.load(Ordering::Relaxed),
        skipped_large_files: skipped_large.load(Ordering::Relaxed),
        cancelled: false,
        elapsed_ms: started.elapsed().as_millis() as u64,
    })
}

#[tauri::command]
pub async fn list_workspace_files(
    root: String,
    index_state: tauri::State<'_, Arc<WorkspaceIndexState>>,
) -> Result<Vec<String>, String> {
    let idx = index_state.inner().clone();
    tokio::task::spawn_blocking(move || {
        let (files, _) = idx.get_or_build(&root);
        files.iter().map(|f| f.rel_path.clone()).collect()
    })
    .await
    .map_err(|e| format!("读取工作区文件列表异常: {e}"))
}

#[tauri::command]
pub async fn refresh_workspace_index(
    root: String,
    index_state: tauri::State<'_, Arc<WorkspaceIndexState>>,
) -> Result<usize, String> {
    let idx = index_state.inner().clone();
    tokio::task::spawn_blocking(move || idx.refresh(&root).0)
        .await
        .map_err(|e| format!("刷新工作区索引异常: {e}"))
}

#[tauri::command]
pub async fn search_workspace_files(
    root: String,
    query: String,
    limit: Option<usize>,
    recent_files: Option<Vec<String>>,
    index_state: tauri::State<'_, Arc<WorkspaceIndexState>>,
) -> Result<QuickOpenSearchResult, String> {
    let idx = index_state.inner().clone();
    let lim = limit.unwrap_or(50);
    let recents = recent_files.unwrap_or_default();
    tokio::task::spawn_blocking(move || {
        search_workspace_files_sync(&idx, &root, &query, lim, &recents)
    })
    .await
    .map_err(|e| format!("文件检索任务异常: {e}"))
}

#[tauri::command]
pub async fn search_in_files(
    root: String,
    query: String,
    case_sensitive: bool,
    regex: bool,
    whole_word: Option<bool>,
    file_mask: Option<String>,
    include_large_files: Option<bool>,
    cancel_state: tauri::State<'_, Arc<SearchCancelState>>,
) -> Result<SearchResponse, String> {
    let cancel = cancel_state.inner().clone();
    let search_id = cancel.current_search_id.fetch_add(1, Ordering::Relaxed) + 1;
    let ww = whole_word.unwrap_or(false);
    let incl_large = include_large_files.unwrap_or(false);
    tokio::task::spawn_blocking(move || {
        search_in_files_sync(
            &root,
            &query,
            case_sensitive,
            regex,
            ww,
            file_mask.as_deref(),
            incl_large,
            &cancel,
            search_id,
        )
    })
    .await
    .map_err(|e| format!("全局搜索任务异常: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;
    use uuid::Uuid;

    fn make_temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("houxue-test-search-{label}-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn skips_binary_large_and_ignored_dirs_and_supports_regex_and_mask() {
        let root = make_temp_dir("core");
        let root_str = root.to_string_lossy().to_string();

        // Normal Chinese markdown file
        fs::create_dir_all(root.join("中文目录")).unwrap();
        fs::write(
            root.join("中文目录").join("笔记 01.md"),
            "第一行\nHello HOUXUE-2026 世界\n",
        )
        .unwrap();

        // TypeScript file for mask testing
        fs::create_dir_all(root.join("src")).unwrap();
        fs::write(root.join("src").join("CodeMirrorEditor.tsx"), "export const tag = 'HOUXUE-2026';\n")
            .unwrap();

        // Binary file with null byte in first 8KB
        let mut bin_data = b"HOUXUE-2026".to_vec();
        bin_data.push(0);
        bin_data.extend_from_slice(b"binary payload");
        fs::write(root.join("sample.bin"), bin_data).unwrap();

        // Large file > 10MB
        let mut large_data = "HOUXUE-2026\n".as_bytes().to_vec();
        large_data.resize((DEFAULT_MAX_SEARCH_FILE_BYTES as usize) + 1024, b'a');
        fs::write(root.join("huge.txt"), large_data).unwrap();

        // Ignored node_modules directory
        fs::create_dir_all(root.join("node_modules").join("pkg")).unwrap();
        fs::write(
            root.join("node_modules").join("pkg").join("index.js"),
            "const x = 'HOUXUE-2026';",
        )
        .unwrap();

        let idx = WorkspaceIndexState::default();
        let cancel = SearchCancelState::default();

        // Quick Open CamelCase + :line jump
        let qo = search_workspace_files_sync(&idx, &root_str, "CME:42", 20, &[]);
        assert_eq!(qo.jump_line, Some(42));
        assert!(!qo.items.is_empty());
        assert_eq!(qo.items[0].relative_path, "src/CodeMirrorEditor.tsx");
        assert!(!qo.items.iter().any(|f| f.relative_path.contains("node_modules")));

        // Literal case-insensitive search skips >10MB by default and reports skipped count
        let res = search_in_files_sync(
            &root_str,
            "houxue-2026",
            false,
            false,
            false,
            None,
            false,
            &cancel,
            0,
        )
        .unwrap();
        assert_eq!(res.files.len(), 2);
        assert_eq!(res.skipped_large_files, 1);

        // File mask filter *.md matches only markdown
        let md_only = search_in_files_sync(
            &root_str,
            "houxue-2026",
            false,
            false,
            false,
            Some("*.md"),
            false,
            &cancel,
            0,
        )
        .unwrap();
        assert_eq!(md_only.files.len(), 1);
        assert_eq!(md_only.files[0].relative_path, "中文目录/笔记 01.md");
        assert_eq!(md_only.files[0].matches[0].line, 2);

        // Include large files toggle finds huge.txt via streaming
        let with_large = search_in_files_sync(
            &root_str,
            "HOUXUE-2026",
            true,
            false,
            false,
            Some("*.txt"),
            true,
            &cancel,
            0,
        )
        .unwrap();
        assert_eq!(with_large.files.len(), 1);
        assert_eq!(with_large.files[0].relative_path, "huge.txt");

        // Regex search
        let re_res = search_in_files_sync(
            &root_str,
            r"HOUXUE-\d{4}",
            true,
            true,
            false,
            Some("*.md"),
            false,
            &cancel,
            0,
        )
        .unwrap();
        assert_eq!(re_res.files.len(), 1);
        assert_eq!(re_res.files[0].matches[0].match_start, 6);
        assert_eq!(re_res.files[0].matches[0].match_end, 17);

        // Invalid regex returns clean Err
        let err = search_in_files_sync(
            &root_str,
            "[unclosed",
            false,
            true,
            false,
            None,
            false,
            &cancel,
            0,
        );
        assert!(err.is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn root_named_target_is_still_indexed() {
        let base = make_temp_dir("named");
        let root = base.join("target");
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("readme.md"), "hello").unwrap();

        let idx = WorkspaceIndexState::default();
        let res = search_workspace_files_sync(&idx, &root.to_string_lossy(), "", 20, &[]);
        assert_eq!(res.total_indexed, 1);
        assert_eq!(res.items[0].relative_path, "readme.md");

        let _ = fs::remove_dir_all(&base);
    }
}
