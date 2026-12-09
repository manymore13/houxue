use std::fs;
use std::path::{Component, Path, PathBuf};
#[cfg(desktop)]
use std::process::Command;
use std::sync::Mutex;
use std::time::Duration;
use tauri::State;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::oneshot;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const MAX_HEADER_BYTES: usize = 16 * 1024;

struct RunningServer {
    root: PathBuf,
    port: u16,
    shutdown_tx: Option<oneshot::Sender<()>>,
}

#[derive(Default)]
pub struct PreviewServerState {
    inner: Mutex<Option<RunningServer>>,
}

impl PreviewServerState {
    pub fn stop(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            if let Some(mut srv) = guard.take() {
                if let Some(tx) = srv.shutdown_tx.take() {
                    let _ = tx.send(());
                }
            }
        }
    }

    pub async fn ensure_running(&self, root: &Path) -> Result<u16, String> {
        let canon_root = fs::canonicalize(root)
            .map_err(|e| format!("无法解析预览根目录 {}: {e}", root.display()))?;
        if !canon_root.is_dir() {
            return Err(format!("预览根目录不是文件夹: {}", canon_root.display()));
        }

        // Reuse existing server if root matches
        {
            let guard = self
                .inner
                .lock()
                .map_err(|_| "PreviewServerState 锁异常".to_string())?;
            if let Some(srv) = guard.as_ref() {
                if srv.root == canon_root {
                    return Ok(srv.port);
                }
            }
        }

        // Different root — shut down previous server before starting a new one
        self.stop();

        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("启动本地预览服务器失败: {e}"))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("获取本地预览端口失败: {e}"))?
            .port();

        let (shutdown_tx, mut shutdown_rx) = oneshot::channel::<()>();
        let serve_root = canon_root.clone();

        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = &mut shutdown_rx => {
                        break;
                    }
                    accept_res = listener.accept() => {
                        match accept_res {
                            Ok((stream, _addr)) => {
                                let root_clone = serve_root.clone();
                                tokio::spawn(async move {
                                    let _ = handle_connection(stream, root_clone).await;
                                });
                            }
                            Err(_) => {
                                tokio::time::sleep(Duration::from_millis(20)).await;
                            }
                        }
                    }
                }
            }
        });

        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "PreviewServerState 锁异常".to_string())?;
        // If another concurrent call started a server while we were binding, shut down old one
        if let Some(mut prev) = guard.take() {
            if let Some(tx) = prev.shutdown_tx.take() {
                let _ = tx.send(());
            }
        }
        *guard = Some(RunningServer {
            root: canon_root,
            port,
            shutdown_tx: Some(shutdown_tx),
        });

        Ok(port)
    }
}

fn percent_encode_segment(seg: &str) -> String {
    let mut out = String::with_capacity(seg.len());
    for b in seg.as_bytes() {
        let is_unreserved = b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~');
        if is_unreserved {
            out.push(*b as char);
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

fn percent_decode(input: &str) -> Result<String, String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return Err("非法的 URL 编码".to_string());
            }
            let hi = (bytes[i + 1] as char).to_digit(16);
            let lo = (bytes[i + 2] as char).to_digit(16);
            match (hi, lo) {
                (Some(h), Some(l)) => {
                    out.push(((h << 4) | l) as u8);
                    i += 3;
                }
                _ => return Err("非法的 URL 十六进制编码".to_string()),
            }
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| "URL 路径不是有效的 UTF-8".to_string())
}

fn mime_for_path(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "html" | "htm" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" | "cjs" => "application/javascript; charset=utf-8",
        "json" | "map" => "application/json; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "bmp" => "image/bmp",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "eot" => "application/vnd.ms-fontobject",
        "wasm" => "application/wasm",
        "xml" => "application/xml; charset=utf-8",
        "txt" | "md" | "markdown" | "csv" => "text/plain; charset=utf-8",
        "pdf" => "application/pdf",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        _ => "application/octet-stream",
    }
}

fn resolve_safe_path(canon_root: &Path, decoded_url_path: &str) -> Result<PathBuf, u16> {
    if decoded_url_path.contains('\0') {
        return Err(400);
    }

    let trimmed = decoded_url_path.trim_start_matches('/');
    let mut rel = PathBuf::new();
    for segment in trimmed.split('/') {
        if segment.is_empty() || segment == "." {
            continue;
        }
        if segment == ".." || segment.contains('\\') {
            return Err(403);
        }
        let p = Path::new(segment);
        let mut comps = p.components();
        match (comps.next(), comps.next()) {
            (Some(Component::Normal(name)), None) => rel.push(name),
            _ => return Err(403),
        }
    }

    let mut candidate = canon_root.join(&rel);
    if candidate.is_dir() {
        let idx_html = candidate.join("index.html");
        let idx_htm = candidate.join("index.htm");
        if idx_html.is_file() {
            candidate = idx_html;
        } else if idx_htm.is_file() {
            candidate = idx_htm;
        } else {
            return Err(404);
        }
    }

    let canon_target = fs::canonicalize(&candidate).map_err(|_| 404u16)?;
    if !canon_target.starts_with(canon_root) {
        return Err(403);
    }
    if !canon_target.is_file() {
        return Err(404);
    }
    Ok(canon_target)
}

async fn write_error_response(stream: &mut TcpStream, status: u16, reason: &str, body: &str) {
    let resp = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(resp.as_bytes()).await;
    let _ = stream.shutdown().await;
}

async fn handle_connection(mut stream: TcpStream, canon_root: PathBuf) -> Result<(), ()> {
    let mut buf = Vec::with_capacity(2048);
    let mut chunk = [0u8; 1024];

    let read_res = tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            let n = stream.read(&mut chunk).await.map_err(|_| ())?;
            if n == 0 {
                break;
            }
            buf.extend_from_slice(&chunk[..n]);
            if buf.windows(4).any(|w| w == b"\r\n\r\n") || buf.len() >= MAX_HEADER_BYTES {
                break;
            }
        }
        Ok::<(), ()>(())
    })
    .await;

    if read_res.is_err() || buf.is_empty() {
        return Err(());
    }

    let req_text = String::from_utf8_lossy(&buf);
    let first_line = req_text.lines().next().unwrap_or("");
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");

    if method != "GET" && method != "HEAD" {
        write_error_response(&mut stream, 405, "Method Not Allowed", "Method Not Allowed").await;
        return Ok(());
    }

    let raw_path = target
        .split('#')
        .next()
        .unwrap_or("/")
        .split('?')
        .next()
        .unwrap_or("/");

    let decoded_path = match percent_decode(raw_path) {
        Ok(p) => p,
        Err(_) => {
            write_error_response(&mut stream, 400, "Bad Request", "Invalid URL encoding").await;
            return Ok(());
        }
    };

    let target_file = match resolve_safe_path(&canon_root, &decoded_path) {
        Ok(p) => p,
        Err(400) => {
            write_error_response(&mut stream, 400, "Bad Request", "Bad Request").await;
            return Ok(());
        }
        Err(403) => {
            write_error_response(&mut stream, 403, "Forbidden", "Forbidden").await;
            return Ok(());
        }
        Err(_) => {
            write_error_response(&mut stream, 404, "Not Found", "Not Found").await;
            return Ok(());
        }
    };

    let data = match tokio::fs::read(&target_file).await {
        Ok(d) => d,
        Err(_) => {
            write_error_response(
                &mut stream,
                500,
                "Internal Server Error",
                "Failed to read file",
            )
            .await;
            return Ok(());
        }
    };

    let mime = mime_for_path(&target_file);
    let header = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nCache-Control: no-store, no-cache, must-revalidate\r\nConnection: close\r\n\r\n",
        data.len()
    );

    let _ = stream.write_all(header.as_bytes()).await;
    if method == "GET" {
        let _ = stream.write_all(&data).await;
    }
    let _ = stream.shutdown().await;
    Ok(())
}

fn build_preview_url(port: u16, root: &Path, file_path: &Path) -> Result<String, String> {
    let canon_root = fs::canonicalize(root)
        .map_err(|e| format!("无法解析根目录 {}: {e}", root.display()))?;
    let canon_file = fs::canonicalize(file_path)
        .map_err(|e| format!("无法解析文件 {}: {e}", file_path.display()))?;
    let rel = canon_file
        .strip_prefix(&canon_root)
        .map_err(|_| "目标文件不在预览根目录内".to_string())?;

    let mut encoded_segments = Vec::new();
    for comp in rel.components() {
        if let Component::Normal(os_str) = comp {
            let seg = os_str.to_string_lossy();
            encoded_segments.push(percent_encode_segment(&seg));
        }
    }

    Ok(format!(
        "http://127.0.0.1:{port}/{}",
        encoded_segments.join("/")
    ))
}

#[tauri::command]
pub async fn start_preview_server(
    root: Option<String>,
    file_path: String,
    state: State<'_, PreviewServerState>,
) -> Result<String, String> {
    let target = PathBuf::from(&file_path);
    let fallback_parent = target
        .parent()
        .map(|p| p.to_path_buf())
        .ok_or_else(|| "无法定位文件所在目录".to_string())?;

    let effective_root = match root.filter(|r| !r.trim().is_empty()) {
        Some(r) => {
            let candidate_root = PathBuf::from(r);
            if let (Ok(cr), Ok(cf)) = (fs::canonicalize(&candidate_root), fs::canonicalize(&target)) {
                if cf.starts_with(&cr) {
                    candidate_root
                } else {
                    fallback_parent
                }
            } else {
                fallback_parent
            }
        }
        None => fallback_parent,
    };

    let port = state.ensure_running(&effective_root).await?;
    build_preview_url(port, &effective_root, &target)
}

#[tauri::command]
pub fn stop_preview_server(state: State<'_, PreviewServerState>) -> Result<(), String> {
    state.stop();
    Ok(())
}

#[tauri::command]
pub fn open_external_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let _ = &app;
    let trimmed = url.trim();
    let lower = trimmed.to_ascii_lowercase();
    if !(lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("mailto:"))
    {
        return Err("仅支持打开 http://、https:// 或 mailto: 链接".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", trimmed])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("打开外部浏览器失败: {e}"))?;
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| format!("打开外部浏览器失败: {e}"))?;
        Ok(())
    }
    #[cfg(all(
        not(target_os = "windows"),
        not(target_os = "macos"),
        not(target_os = "android"),
        not(target_os = "ios")
    ))]
    {
        Command::new("xdg-open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| format!("打开外部浏览器失败: {e}"))?;
        Ok(())
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        use tauri_plugin_opener::OpenerExt;
        app.opener()
            .open_url(trimmed, None::<&str>)
            .map_err(|e| format!("打开外部链接失败: {e}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use uuid::Uuid;

    async fn send_raw_http(port: u16, request: &str) -> String {
        let mut stream = TcpStream::connect(format!("127.0.0.1:{port}"))
            .await
            .expect("connect should succeed");
        stream
            .write_all(request.as_bytes())
            .await
            .expect("write should succeed");
        let mut resp = Vec::new();
        stream
            .read_to_end(&mut resp)
            .await
            .expect("read should succeed");
        String::from_utf8_lossy(&resp).to_string()
    }

    #[tokio::test]
    async fn serves_html_assets_and_blocks_traversal() {
        let temp_dir = std::env::temp_dir().join(format!("houxue-preview-test-{}", Uuid::new_v4()));
        fs::create_dir_all(temp_dir.join("sub")).unwrap();
        fs::write(
            temp_dir.join("index.html"),
            "<!doctype html><h1>Hello Houxue</h1>",
        )
        .unwrap();
        fs::write(temp_dir.join("sub").join("中文 页面.html"), "<p>中文</p>").unwrap();
        fs::write(temp_dir.join("app.js"), "console.log('ok');").unwrap();

        let state = PreviewServerState::default();
        let port = state
            .ensure_running(&temp_dir)
            .await
            .expect("server should start");

        // Reusing same root returns the same port
        let port2 = state.ensure_running(&temp_dir).await.unwrap();
        assert_eq!(port, port2);

        // Serve index.html
        let resp = send_raw_http(port, "GET /index.html HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").await;
        assert!(resp.starts_with("HTTP/1.1 200 OK"));
        assert!(resp.contains("Content-Type: text/html; charset=utf-8"));
        assert!(resp.contains("Cache-Control: no-store"));
        assert!(resp.contains("<h1>Hello Houxue</h1>"));

        // Serve JS with query string
        let js_resp =
            send_raw_http(port, "GET /app.js?v=123 HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").await;
        assert!(js_resp.starts_with("HTTP/1.1 200 OK"));
        assert!(js_resp.contains("application/javascript"));

        // Serve Chinese filename with space via build_preview_url
        let url = build_preview_url(port, &temp_dir, &temp_dir.join("sub").join("中文 页面.html"))
            .unwrap();
        let path_part = url.strip_prefix(&format!("http://127.0.0.1:{port}")).unwrap();
        let cn_resp = send_raw_http(
            port,
            &format!("GET {path_part} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"),
        )
        .await;
        assert!(cn_resp.starts_with("HTTP/1.1 200 OK"));
        assert!(cn_resp.contains("<p>中文</p>"));

        // Block path traversal
        let traversal =
            send_raw_http(port, "GET /../secret.txt HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").await;
        assert!(traversal.starts_with("HTTP/1.1 403 Forbidden"));

        // Missing file -> 404
        let missing =
            send_raw_http(port, "GET /nope.html HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").await;
        assert!(missing.starts_with("HTTP/1.1 404 Not Found"));

        // POST -> 405
        let post = send_raw_http(port, "POST /index.html HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").await;
        assert!(post.starts_with("HTTP/1.1 405 Method Not Allowed"));

        state.stop();
        let _ = fs::remove_dir_all(&temp_dir);
    }
}
