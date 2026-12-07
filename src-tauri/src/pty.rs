use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

struct PtySession {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn portable_pty::Child + Send + Sync>,
}

fn kill_process_tree(pid: Option<u32>) {
    #[cfg(target_os = "windows")]
    if let Some(pid) = pid {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
    }
    #[cfg(not(target_os = "windows"))]
    let _ = pid;
}

fn terminate_session(mut session: PtySession) {
    let pid = session.child.process_id();
    // Drop PTY handles first so ConPTY closes and any blocked reader thread wakes up immediately
    drop(session.writer);
    drop(session.master);
    kill_process_tree(pid);
    let _ = session.child.kill();
    let _ = session.child.try_wait();
}

pub(crate) fn decode_utf8_stream(pending: &mut Vec<u8>, incoming: &[u8]) -> String {
    pending.extend_from_slice(incoming);
    let mut out = String::new();
    let mut offset = 0usize;

    while offset < pending.len() {
        match std::str::from_utf8(&pending[offset..]) {
            Ok(valid) => {
                out.push_str(valid);
                offset = pending.len();
            }
            Err(err) => {
                let valid_len = err.valid_up_to();
                if valid_len > 0 {
                    if let Ok(valid) = std::str::from_utf8(&pending[offset..offset + valid_len]) {
                        out.push_str(valid);
                    }
                    offset += valid_len;
                }
                match err.error_len() {
                    Some(invalid_len) => {
                        out.push('\u{FFFD}');
                        offset += invalid_len;
                    }
                    None => {
                        // Incomplete UTF-8 sequence at end of chunk; keep in pending for next read
                        break;
                    }
                }
            }
        }
    }

    pending.drain(..offset);
    out
}

#[derive(Clone, Default)]
pub struct PtyManager {
    sessions: Arc<Mutex<HashMap<String, PtySession>>>,
}

impl PtyManager {
    pub fn kill_all(&self) {
        let drained: Vec<PtySession> = if let Ok(mut map) = self.sessions.lock() {
            map.drain().map(|(_, s)| s).collect()
        } else {
            Vec::new()
        };
        for session in drained {
            terminate_session(session);
        }
    }
}

#[tauri::command]
pub fn pty_spawn(
    shell: String,
    cwd: String,
    cols: u16,
    rows: u16,
    app: AppHandle,
    manager: tauri::State<'_, PtyManager>,
) -> Result<String, String> {
    let pty_system = native_pty_system();
    let pair = pty_system
        .openpty(PtySize {
            rows: rows.max(4),
            cols: cols.max(10),
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| format!("无法打开 PTY: {e}"))?;

    let program = if shell == "cmd" {
        "cmd.exe"
    } else {
        "powershell.exe"
    };
    let mut cmd = CommandBuilder::new(program);
    if program == "powershell.exe" {
        cmd.arg("-NoLogo");
    }
    if !cwd.trim().is_empty() && Path::new(&cwd).is_dir() {
        cmd.cwd(&cwd);
    }

    let mut child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("启动终端失败 ({program}): {e}"))?;
    drop(pair.slave);

    let mut reader = match pair.master.try_clone_reader() {
        Ok(r) => r,
        Err(e) => {
            kill_process_tree(child.process_id());
            let _ = child.kill();
            return Err(format!("克隆 PTY reader 失败: {e}"));
        }
    };
    let writer = match pair.master.take_writer() {
        Ok(w) => w,
        Err(e) => {
            kill_process_tree(child.process_id());
            let _ = child.kill();
            return Err(format!("获取 PTY writer 失败: {e}"));
        }
    };

    let id = Uuid::new_v4().to_string();
    {
        let mut map = manager.sessions.lock().map_err(|_| "PTY 锁异常")?;
        map.insert(
            id.clone(),
            PtySession {
                master: pair.master,
                writer,
                child,
            },
        );
    }

    let app_handle = app.clone();
    let pty_id = id.clone();
    let sessions_arc = manager.sessions.clone();

    std::thread::spawn(move || {
        let mut buf = [0u8; 4096];
        let mut pending = Vec::new();
        loop {
            match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let chunk = decode_utf8_stream(&mut pending, &buf[..n]);
                    if !chunk.is_empty() {
                        let _ = app_handle.emit(&format!("pty:output:{pty_id}"), chunk);
                    }
                }
            }
        }
        if !pending.is_empty() {
            let tail = String::from_utf8_lossy(&pending).to_string();
            let _ = app_handle.emit(&format!("pty:output:{pty_id}"), tail);
        }

        let removed = sessions_arc
            .lock()
            .ok()
            .and_then(|mut map| map.remove(&pty_id));
        let exit_code = if let Some(mut session) = removed {
            session
                .child
                .try_wait()
                .ok()
                .flatten()
                .map(|s| s.exit_code() as i32)
                .unwrap_or(0)
        } else {
            0
        };
        let _ = app_handle.emit(&format!("pty:exit:{pty_id}"), exit_code);
    });

    Ok(id)
}

#[tauri::command]
pub fn pty_write(
    pty_id: String,
    data: String,
    manager: tauri::State<'_, PtyManager>,
) -> Result<(), String> {
    let mut map = manager.sessions.lock().map_err(|_| "PTY 锁异常")?;
    if let Some(session) = map.get_mut(&pty_id) {
        session
            .writer
            .write_all(data.as_bytes())
            .map_err(|e| format!("写入终端失败: {e}"))?;
        let _ = session.writer.flush();
    }
    Ok(())
}

#[tauri::command]
pub fn pty_resize(
    pty_id: String,
    cols: u16,
    rows: u16,
    manager: tauri::State<'_, PtyManager>,
) -> Result<(), String> {
    let map = manager.sessions.lock().map_err(|_| "PTY 锁异常")?;
    if let Some(session) = map.get(&pty_id) {
        session
            .master
            .resize(PtySize {
                rows: rows.max(4),
                cols: cols.max(10),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("调整终端尺寸失败: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn pty_kill(pty_id: String, manager: tauri::State<'_, PtyManager>) -> Result<(), String> {
    let removed = {
        let mut map = manager.sessions.lock().map_err(|_| "PTY 锁异常")?;
        map.remove(&pty_id)
    };
    if let Some(session) = removed {
        terminate_session(session);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decode_utf8_stream_preserves_split_chinese_chars() {
        let bytes = "你好世界".as_bytes();
        let mut pending = Vec::new();
        // Split right in the middle of the 3-byte char '好'
        let part1 = decode_utf8_stream(&mut pending, &bytes[..4]);
        let part2 = decode_utf8_stream(&mut pending, &bytes[4..]);
        assert_eq!(part1, "你");
        assert_eq!(part2, "好世界");
        assert!(pending.is_empty());
    }

    #[test]
    fn decode_utf8_stream_replaces_invalid_bytes_without_looping() {
        let mut pending = Vec::new();
        let out = decode_utf8_stream(&mut pending, &[b'A', 0xFF, b'B']);
        assert_eq!(out, "A\u{FFFD}B");
        assert!(pending.is_empty());
    }
}
