use crate::fs::normalize_path_key;
use regex::RegexBuilder;
use serde::Serialize;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, RwLock};

/// Record a byte-offset checkpoint every N virtual lines.
/// For a 1GB file with 15M lines, this is ~7,500 u64 entries (~60 KB RAM).
const CHECKPOINT_INTERVAL: usize = 2048;

/// Cap each virtual line at 8 KB so even a 100MB single-line minified JSON
/// never tries to ship 100MB in a single line over IPC.
pub const MAX_VIRTUAL_LINE_BYTES: usize = 8192;

const READ_BUF_SIZE: usize = 1024 * 1024; // 1 MB streaming buffer
const MAX_REGEX_SIZE_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LargeFileInfo {
    pub path: String,
    pub size: u64,
    pub total_lines: usize,
    pub indexed: bool,
    pub indexed_bytes: u64,
    pub eol: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LargeFileLine {
    pub line_number: usize, // 1-based virtual line number
    pub text: String,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LargeFileLinesPayload {
    pub path: String,
    pub start_line: usize, // 0-based
    pub total_lines: usize,
    pub indexed: bool,
    pub size: u64,
    pub lines: Vec<LargeFileLine>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LargeFileSearchMatch {
    pub line: usize, // 1-based
    pub column: usize,
    pub text: String,
    pub match_start: usize,
    pub match_end: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LargeFileSearchResult {
    pub matches: Vec<LargeFileSearchMatch>,
    pub has_more: bool,
    pub cancelled: bool,
}

struct SparseLineIndex {
    checkpoints: Vec<u64>,
    total_lines: usize,
    indexed_bytes: u64,
    indexed: bool,
    avg_line_bytes: f64,
    file_size: u64,
    /// Bytes accumulated since the last virtual line break at `indexed_bytes`.
    trailing_line_bytes: usize,
}

impl SparseLineIndex {
    fn new(file_size: u64, avg_line_bytes: f64) -> Self {
        let est_lines = if file_size == 0 {
            1
        } else {
            ((file_size as f64 / avg_line_bytes.max(16.0)).ceil() as usize).max(1)
        };
        Self {
            checkpoints: vec![0],
            total_lines: est_lines,
            indexed_bytes: 0,
            indexed: file_size == 0,
            avg_line_bytes: avg_line_bytes.max(16.0),
            file_size,
            trailing_line_bytes: 0,
        }
    }

    fn effective_total_lines(&self) -> usize {
        if self.indexed {
            self.total_lines.max(1)
        } else {
            let est = ((self.file_size as f64 / self.avg_line_bytes.max(16.0)).ceil() as usize)
                .max(1);
            est.max(self.total_lines)
        }
    }
}

struct LargeFileSession {
    path: PathBuf,
    eol: String,
    cancel_index: Arc<AtomicBool>,
    latest_search_id: Arc<AtomicU64>,
    index: Arc<RwLock<SparseLineIndex>>,
}

#[derive(Default)]
pub struct LargeFileManager {
    sessions: Mutex<HashMap<String, Arc<LargeFileSession>>>,
}

impl LargeFileManager {
    pub fn close_all(&self) {
        if let Ok(mut map) = self.sessions.lock() {
            for (_, session) in map.drain() {
                session.cancel_index.store(true, Ordering::Relaxed);
            }
        }
    }

    pub fn close(&self, path: &str) {
        let key = normalize_path_key(Path::new(path));
        if let Ok(mut map) = self.sessions.lock() {
            if let Some(session) = map.remove(&key) {
                session.cancel_index.store(true, Ordering::Relaxed);
            }
        }
    }

    fn get_or_open(&self, path: &str) -> Result<Arc<LargeFileSession>, String> {
        let key = normalize_path_key(Path::new(path));
        if let Ok(map) = self.sessions.lock() {
            if let Some(existing) = map.get(&key) {
                return Ok(existing.clone());
            }
        }
        let session = create_session(Path::new(path))?;
        if let Ok(mut map) = self.sessions.lock() {
            map.insert(key, session.clone());
        }
        Ok(session)
    }
}

fn probe_file_stats(path: &Path) -> Result<(u64, String, f64), String> {
    let meta = fs::metadata(path).map_err(|e| format!("读取文件信息失败: {e}"))?;
    if meta.is_dir() {
        return Err("不能以文件方式打开目录".to_string());
    }
    let size = meta.len();
    let mut file = File::open(path).map_err(|e| format!("打开大文件失败: {e}"))?;
    let sample_len = (64 * 1024usize).min(size as usize);
    let mut sample = vec![0u8; sample_len];
    let mut read_total = 0;
    while read_total < sample_len {
        match file.read(&mut sample[read_total..]) {
            Ok(0) => break,
            Ok(n) => read_total += n,
            Err(e) => return Err(format!("读取文件头失败: {e}")),
        }
    }
    sample.truncate(read_total);

    let eol = if sample.windows(2).any(|w| w == b"\r\n") {
        "CRLF".to_string()
    } else {
        "LF".to_string()
    };

    let mut breaks = 0usize;
    let mut run = 0usize;
    for &b in &sample {
        run += 1;
        if b == b'\n' || run >= MAX_VIRTUAL_LINE_BYTES {
            breaks += 1;
            run = 0;
        }
    }
    let avg = if breaks > 0 {
        (read_total as f64 / breaks as f64).clamp(16.0, MAX_VIRTUAL_LINE_BYTES as f64)
    } else if read_total > 0 {
        (read_total as f64).clamp(64.0, MAX_VIRTUAL_LINE_BYTES as f64)
    } else {
        80.0
    };

    Ok((size, eol, avg))
}

fn create_session(path: &Path) -> Result<Arc<LargeFileSession>, String> {
    let (size, eol, avg) = probe_file_stats(path)?;
    let cancel_index = Arc::new(AtomicBool::new(false));
    let index = Arc::new(RwLock::new(SparseLineIndex::new(size, avg)));
    let session = Arc::new(LargeFileSession {
        path: path.to_path_buf(),
        eol,
        cancel_index: cancel_index.clone(),
        latest_search_id: Arc::new(AtomicU64::new(0)),
        index: index.clone(),
    });

    if size > 0 {
        let bg_path = path.to_path_buf();
        let bg_cancel = cancel_index;
        let bg_index = index;
        std::thread::spawn(move || {
            index_file_from(&bg_path, 0, &bg_index, &bg_cancel);
        });
    }

    Ok(session)
}

/// Incrementally scans a file from `start_offset` to EOF, appending checkpoints
/// into `index`. Used for both initial background indexing and live tail growth.
fn index_file_from(
    path: &Path,
    start_offset: u64,
    index: &Arc<RwLock<SparseLineIndex>>,
    cancel: &Arc<AtomicBool>,
) {
    let mut file = match File::open(path) {
        Ok(f) => f,
        Err(_) => return,
    };
    let file_size = match file.metadata() {
        Ok(m) => m.len(),
        Err(_) => return,
    };
    if start_offset > file_size {
        return;
    }
    if start_offset > 0 && file.seek(SeekFrom::Start(start_offset)).is_err() {
        return;
    }

    let (mut line_idx, mut run_bytes) = {
        let guard = match index.read() {
            Ok(g) => g,
            Err(_) => return,
        };
        if start_offset == 0 {
            (0usize, 0usize)
        } else if guard.trailing_line_bytes > 0 {
            (guard.total_lines.saturating_sub(1), guard.trailing_line_bytes)
        } else {
            (guard.total_lines, 0usize)
        }
    };

    let mut reader = BufReader::with_capacity(READ_BUF_SIZE, file);
    let mut buf = vec![0u8; 256 * 1024];
    let mut offset = start_offset;
    let mut pending_checkpoints: Vec<(usize, u64)> = Vec::new();
    let mut last_flush_offset = start_offset;

    loop {
        if cancel.load(Ordering::Relaxed) {
            return;
        }
        let n = match reader.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => n,
            Err(_) => break,
        };

        for (i, &b) in buf[..n].iter().enumerate() {
            run_bytes += 1;
            if b == b'\n' || run_bytes >= MAX_VIRTUAL_LINE_BYTES {
                line_idx += 1;
                run_bytes = 0;
                if line_idx % CHECKPOINT_INTERVAL == 0 {
                    let next_line_offset = offset + (i as u64) + 1;
                    pending_checkpoints.push((line_idx / CHECKPOINT_INTERVAL, next_line_offset));
                }
            }
        }
        offset += n as u64;

        // Periodically publish progress every ~8 MB so UI can show indexing progress
        if offset - last_flush_offset >= 8 * 1024 * 1024 {
            last_flush_offset = offset;
            if let Ok(mut guard) = index.write() {
                for (cp_idx, cp_off) in pending_checkpoints.drain(..) {
                    if cp_idx == guard.checkpoints.len() {
                        guard.checkpoints.push(cp_off);
                    }
                }
                guard.indexed_bytes = offset;
                guard.file_size = file_size;
                guard.total_lines = line_idx + 1;
                if line_idx > 0 {
                    guard.avg_line_bytes =
                        (offset as f64 / line_idx as f64).clamp(16.0, MAX_VIRTUAL_LINE_BYTES as f64);
                }
            }
        }
    }

    if cancel.load(Ordering::Relaxed) {
        return;
    }

    // Finalize exact line count
    let total_lines = if offset == 0 {
        1
    } else if run_bytes > 0 {
        line_idx + 1
    } else {
        line_idx.max(1)
    };

    if let Ok(mut guard) = index.write() {
        for (cp_idx, cp_off) in pending_checkpoints.drain(..) {
            if cp_idx == guard.checkpoints.len() {
                guard.checkpoints.push(cp_off);
            }
        }
        guard.indexed_bytes = offset;
        guard.file_size = offset.max(file_size);
        guard.total_lines = total_lines;
        guard.trailing_line_bytes = run_bytes;
        guard.indexed = true;
        if total_lines > 0 && offset > 0 {
            guard.avg_line_bytes =
                (offset as f64 / total_lines as f64).clamp(16.0, MAX_VIRTUAL_LINE_BYTES as f64);
        }
    }
}

/// Checks if the file changed on disk (grew or shrank) and updates index accordingly.
fn sync_session_with_disk(session: &Arc<LargeFileSession>) -> Result<(), String> {
    let meta = fs::metadata(&session.path).map_err(|e| format!("读取文件信息失败: {e}"))?;
    let disk_size = meta.len();
    let (indexed, indexed_bytes, prev_size) = {
        let g = session
            .index
            .read()
            .map_err(|_| "索引锁异常".to_string())?;
        (g.indexed, g.indexed_bytes, g.file_size)
    };

    if disk_size > prev_size && indexed {
        // File grew (e.g. live log tailing): incrementally index appended bytes synchronously
        // if growth is <= 16MB, otherwise spawn background thread.
        let delta = disk_size - indexed_bytes;
        if delta <= 16 * 1024 * 1024 {
            index_file_from(&session.path, indexed_bytes, &session.index, &session.cancel_index);
        } else {
            if let Ok(mut g) = session.index.write() {
                g.indexed = false;
                g.file_size = disk_size;
            }
            let p = session.path.clone();
            let idx = session.index.clone();
            let cancel = session.cancel_index.clone();
            std::thread::spawn(move || {
                index_file_from(&p, indexed_bytes, &idx, &cancel);
            });
        }
    } else if disk_size < prev_size {
        // File was truncated or overwritten: rebuild index from 0
        if let Ok(mut g) = session.index.write() {
            *g = SparseLineIndex::new(disk_size, g.avg_line_bytes);
        }
        let p = session.path.clone();
        let idx = session.index.clone();
        let cancel = session.cancel_index.clone();
        std::thread::spawn(move || {
            index_file_from(&p, 0, &idx, &cancel);
        });
    }
    Ok(())
}

/// Reads up to `count` virtual lines starting at `start_line` (0-based).
fn read_virtual_lines(
    session: &LargeFileSession,
    start_line: usize,
    count: usize,
) -> Result<LargeFileLinesPayload, String> {
    let count = count.clamp(1, 500);
    let (seek_offset, lines_to_skip, total_lines, indexed, file_size) = {
        let g = session
            .index
            .read()
            .map_err(|_| "索引锁异常".to_string())?;
        let cp_idx = start_line / CHECKPOINT_INTERVAL;
        if cp_idx < g.checkpoints.len() {
            (
                g.checkpoints[cp_idx],
                start_line - cp_idx * CHECKPOINT_INTERVAL,
                g.effective_total_lines(),
                g.indexed,
                g.file_size,
            )
        } else {
            // Beyond currently indexed checkpoints (still indexing in background):
            // Estimate byte offset and seek directly so user can scroll immediately.
            let est_offset = ((start_line as f64) * g.avg_line_bytes) as u64;
            let clamped = est_offset.min(g.file_size.saturating_sub(1));
            (clamped, 0, g.effective_total_lines(), g.indexed, g.file_size)
        }
    };

    let mut file = File::open(&session.path).map_err(|e| format!("打开文件失败: {e}"))?;
    if seek_offset > 0 {
        file.seek(SeekFrom::Start(seek_offset))
            .map_err(|e| format!("文件定位失败: {e}"))?;
    }

    let mut reader = BufReader::with_capacity(64 * 1024, file);
    let mut byte_buf = [0u8; 8192];
    let mut buf_pos = 0usize;
    let mut buf_len = 0usize;

    let read_next_virtual_line = |reader: &mut BufReader<File>,
                                  byte_buf: &mut [u8; 8192],
                                  buf_pos: &mut usize,
                                  buf_len: &mut usize,
                                  out: &mut Vec<u8>|
     -> std::io::Result<Option<bool>> {
        out.clear();
        let mut hit_newline = false;
        while out.len() < MAX_VIRTUAL_LINE_BYTES {
            if *buf_pos >= *buf_len {
                *buf_len = reader.read(byte_buf)?;
                *buf_pos = 0;
                if *buf_len == 0 {
                    break;
                }
            }
            let avail = &byte_buf[*buf_pos..*buf_len];
            let max_take = (MAX_VIRTUAL_LINE_BYTES - out.len()).min(avail.len());
            let slice = &avail[..max_take];
            if let Some(nl_pos) = slice.iter().position(|&b| b == b'\n') {
                out.extend_from_slice(&slice[..nl_pos]);
                *buf_pos += nl_pos + 1;
                hit_newline = true;
                break;
            } else {
                out.extend_from_slice(slice);
                *buf_pos += max_take;
            }
        }
        if out.is_empty() && !hit_newline {
            Ok(None)
        } else {
            Ok(Some(!hit_newline && out.len() >= MAX_VIRTUAL_LINE_BYTES))
        }
    };

    let mut line_bytes = Vec::with_capacity(1024);

    // Skip lines from checkpoint to `start_line`
    for _ in 0..lines_to_skip {
        match read_next_virtual_line(
            &mut reader,
            &mut byte_buf,
            &mut buf_pos,
            &mut buf_len,
            &mut line_bytes,
        ) {
            Ok(Some(_)) => {}
            Ok(None) => break,
            Err(e) => return Err(format!("读取行失败: {e}")),
        }
    }

    let mut lines = Vec::with_capacity(count);
    for i in 0..count {
        match read_next_virtual_line(
            &mut reader,
            &mut byte_buf,
            &mut buf_pos,
            &mut buf_len,
            &mut line_bytes,
        ) {
            Ok(Some(was_split)) => {
                if line_bytes.last() == Some(&b'\r') {
                    line_bytes.pop();
                }
                let text = String::from_utf8_lossy(&line_bytes).into_owned();
                lines.push(LargeFileLine {
                    line_number: start_line + i + 1,
                    text,
                    truncated: was_split,
                });
            }
            Ok(None) => break,
            Err(e) => return Err(format!("读取行失败: {e}")),
        }
    }

    Ok(LargeFileLinesPayload {
        path: session.path.to_string_lossy().to_string(),
        start_line,
        total_lines,
        indexed,
        size: file_size,
        lines,
    })
}

fn search_large_file_stream(
    session: &LargeFileSession,
    query: &str,
    case_sensitive: bool,
    use_regex: bool,
    start_line: usize,
    max_matches: usize,
    search_id: u64,
) -> Result<LargeFileSearchResult, String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(LargeFileSearchResult {
            matches: vec![],
            has_more: false,
            cancelled: false,
        });
    }

    let pattern = if use_regex {
        q.to_string()
    } else {
        regex::escape(q)
    };
    let re = RegexBuilder::new(&pattern)
        .case_insensitive(!case_sensitive)
        .size_limit(MAX_REGEX_SIZE_BYTES)
        .build()
        .map_err(|e| format!("正则表达式无效: {e}"))?;

    let max_matches = max_matches.clamp(1, 500);

    // Seek to nearest checkpoint for start_line if available
    let (seek_offset, mut current_line) = {
        let g = session
            .index
            .read()
            .map_err(|_| "索引锁异常".to_string())?;
        let cp_idx = start_line / CHECKPOINT_INTERVAL;
        if cp_idx < g.checkpoints.len() {
            (g.checkpoints[cp_idx], cp_idx * CHECKPOINT_INTERVAL)
        } else {
            (0u64, 0usize)
        }
    };

    let mut file = File::open(&session.path).map_err(|e| format!("打开文件失败: {e}"))?;
    if seek_offset > 0 {
        file.seek(SeekFrom::Start(seek_offset))
            .map_err(|e| format!("文件定位失败: {e}"))?;
    }

    let mut reader = BufReader::with_capacity(READ_BUF_SIZE, file);
    let mut byte_buf = vec![0u8; 256 * 1024];
    let mut buf_pos = 0usize;
    let mut buf_len = 0usize;
    let mut line_bytes = Vec::with_capacity(1024);
    let mut matches = Vec::new();
    let mut has_more = false;
    let mut lines_checked = 0usize;

    loop {
        if lines_checked % 1024 == 0
            && session.latest_search_id.load(Ordering::Relaxed) != search_id
        {
            return Ok(LargeFileSearchResult {
                matches: vec![],
                has_more: false,
                cancelled: true,
            });
        }

        line_bytes.clear();
        let mut hit_newline = false;
        while line_bytes.len() < MAX_VIRTUAL_LINE_BYTES {
            if buf_pos >= buf_len {
                buf_len = reader
                    .read(&mut byte_buf)
                    .map_err(|e| format!("流式搜索读取失败: {e}"))?;
                buf_pos = 0;
                if buf_len == 0 {
                    break;
                }
            }
            let avail = &byte_buf[buf_pos..buf_len];
            let max_take = (MAX_VIRTUAL_LINE_BYTES - line_bytes.len()).min(avail.len());
            let slice = &avail[..max_take];
            if let Some(nl_pos) = slice.iter().position(|&b| b == b'\n') {
                line_bytes.extend_from_slice(&slice[..nl_pos]);
                buf_pos += nl_pos + 1;
                hit_newline = true;
                break;
            } else {
                line_bytes.extend_from_slice(slice);
                buf_pos += max_take;
            }
        }

        if line_bytes.is_empty() && !hit_newline {
            break;
        }

        let this_line = current_line;
        current_line += 1;
        lines_checked += 1;

        if this_line < start_line {
            continue;
        }

        if line_bytes.last() == Some(&b'\r') {
            line_bytes.pop();
        }
        let line_str = String::from_utf8_lossy(&line_bytes);
        if let Some(m) = re.find(&line_str) {
            if matches.len() >= max_matches {
                has_more = true;
                break;
            }
            let char_start = line_str[..m.start()].chars().count();
            let char_len = line_str[m.start()..m.end()].chars().count();
            let preview: String = line_str.chars().take(240).collect();
            matches.push(LargeFileSearchMatch {
                line: this_line + 1,
                column: char_start + 1,
                text: preview,
                match_start: char_start,
                match_end: char_start + char_len,
            });
        }
    }

    Ok(LargeFileSearchResult {
        matches,
        has_more,
        cancelled: false,
    })
}

fn build_info(session: &LargeFileSession) -> Result<LargeFileInfo, String> {
    let g = session
        .index
        .read()
        .map_err(|_| "索引锁异常".to_string())?;
    Ok(LargeFileInfo {
        path: session.path.to_string_lossy().to_string(),
        size: g.file_size,
        total_lines: g.effective_total_lines(),
        indexed: g.indexed,
        indexed_bytes: g.indexed_bytes,
        eol: session.eol.clone(),
    })
}

#[tauri::command]
pub async fn large_file_open(
    path: String,
    state: tauri::State<'_, LargeFileManager>,
) -> Result<LargeFileInfo, String> {
    let session = state.get_or_open(&path)?;
    tokio::task::spawn_blocking(move || {
        sync_session_with_disk(&session)?;
        build_info(&session)
    })
    .await
    .map_err(|e| format!("打开大文件任务异常: {e}"))?
}

#[tauri::command]
pub async fn large_file_info(
    path: String,
    state: tauri::State<'_, LargeFileManager>,
) -> Result<LargeFileInfo, String> {
    let session = state.get_or_open(&path)?;
    tokio::task::spawn_blocking(move || {
        sync_session_with_disk(&session)?;
        build_info(&session)
    })
    .await
    .map_err(|e| format!("获取大文件信息异常: {e}"))?
}

#[tauri::command]
pub async fn large_file_read_lines(
    path: String,
    start_line: usize,
    count: usize,
    state: tauri::State<'_, LargeFileManager>,
) -> Result<LargeFileLinesPayload, String> {
    let session = state.get_or_open(&path)?;
    tokio::task::spawn_blocking(move || read_virtual_lines(&session, start_line, count))
        .await
        .map_err(|e| format!("读取大文件行异常: {e}"))?
}

#[tauri::command]
pub async fn large_file_search(
    path: String,
    query: String,
    case_sensitive: bool,
    regex: bool,
    start_line: usize,
    max_matches: Option<usize>,
    state: tauri::State<'_, LargeFileManager>,
) -> Result<LargeFileSearchResult, String> {
    let session = state.get_or_open(&path)?;
    let search_id = session.latest_search_id.fetch_add(1, Ordering::Relaxed) + 1;
    let limit = max_matches.unwrap_or(200);
    tokio::task::spawn_blocking(move || {
        search_large_file_stream(
            &session,
            &query,
            case_sensitive,
            regex,
            start_line,
            limit,
            search_id,
        )
    })
    .await
    .map_err(|e| format!("搜索大文件异常: {e}"))?
}

#[tauri::command]
pub fn large_file_close(path: String, state: tauri::State<'_, LargeFileManager>) {
    state.close(&path);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use uuid::Uuid;

    fn make_temp_file(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("houxue-test-lf-{label}-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir.join("sample.log")
    }

    #[test]
    fn sparse_index_reads_exact_lines_and_handles_tail_growth() {
        let file_path = make_temp_file("lines");
        {
            let mut f = File::create(&file_path).unwrap();
            for i in 1..=5000 {
                writeln!(f, "LINE-{i:05} payload hello world").unwrap();
            }
        }

        let session = create_session(&file_path).unwrap();
        // Wait for background indexer to finish
        for _ in 0..100 {
            if build_info(&session).unwrap().indexed {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }

        let info = build_info(&session).unwrap();
        assert!(info.indexed);
        assert_eq!(info.total_lines, 5000);

        // Read across checkpoint boundary (2048)
        let page = read_virtual_lines(&session, 2046, 5).unwrap();
        assert_eq!(page.lines.len(), 5);
        assert_eq!(page.lines[0].line_number, 2047);
        assert!(page.lines[0].text.starts_with("LINE-02047"));
        assert_eq!(page.lines[4].line_number, 2051);
        assert!(page.lines[4].text.starts_with("LINE-02051"));

        // Append more lines (Tail Follow)
        {
            let mut f = fs::OpenOptions::new().append(true).open(&file_path).unwrap();
            writeln!(f, "LINE-05001 appended tail line").unwrap();
            writeln!(f, "LINE-05002 final tail line").unwrap();
        }
        sync_session_with_disk(&session).unwrap();
        let info2 = build_info(&session).unwrap();
        assert_eq!(info2.total_lines, 5002);

        let tail = read_virtual_lines(&session, 5000, 5).unwrap();
        assert_eq!(tail.lines.len(), 2);
        assert!(tail.lines[1].text.contains("final tail line"));

        // Stream search
        let res = search_large_file_stream(&session, "LINE-04999", true, false, 0, 10, 0).unwrap();
        assert_eq!(res.matches.len(), 1);
        assert_eq!(res.matches[0].line, 4999);

        let _ = fs::remove_dir_all(file_path.parent().unwrap());
    }

    #[test]
    fn handles_ultra_long_single_line_without_oom() {
        let file_path = make_temp_file("singleline");
        // 30 KB single line with zero newlines
        let content = "a".repeat(30_000);
        fs::write(&file_path, &content).unwrap();

        let session = create_session(&file_path).unwrap();
        for _ in 0..100 {
            if build_info(&session).unwrap().indexed {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }

        let info = build_info(&session).unwrap();
        assert!(info.indexed);
        assert_eq!(info.total_lines, 4); // ceil(30000 / 8192) = 4 virtual slices

        let page = read_virtual_lines(&session, 0, 10).unwrap();
        assert_eq!(page.lines.len(), 4);
        assert_eq!(page.lines[0].text.len(), MAX_VIRTUAL_LINE_BYTES);
        assert!(page.lines[0].truncated);
        assert_eq!(page.lines[3].text.len(), 30_000 - 3 * MAX_VIRTUAL_LINE_BYTES);

        let _ = fs::remove_dir_all(file_path.parent().unwrap());
    }
}
