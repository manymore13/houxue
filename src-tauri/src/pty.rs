#[cfg(desktop)]
use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
#[cfg(desktop)]
use std::collections::HashMap;
#[cfg(desktop)]
use std::io::{Read, Write};
#[cfg(desktop)]
use std::path::Path;
#[cfg(desktop)]
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};
#[cfg(desktop)]
use uuid::Uuid;

#[cfg(all(desktop, target_os = "windows"))]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[cfg(desktop)]
struct PtySession {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn portable_pty::Child + Send + Sync>,
}

#[cfg(desktop)]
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

#[cfg(desktop)]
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

#[cfg(desktop)]
#[derive(Clone, Default)]
pub struct PtyManager {
    sessions: Arc<Mutex<HashMap<String, PtySession>>>,
}

#[cfg(desktop)]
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

    pub fn pid(&self, pty_id: &str) -> Option<u32> {
        self.sessions
            .lock()
            .ok()
            .and_then(|map| map.get(pty_id).and_then(|s| s.child.process_id()))
    }

    pub fn active_count(&self) -> usize {
        self.sessions.lock().map(|map| map.len()).unwrap_or(0)
    }

    pub fn spawn_with_callbacks<FOut, FExit>(
        &self,
        shell: &str,
        cwd: &str,
        cols: u16,
        rows: u16,
        on_output: FOut,
        on_exit: FExit,
    ) -> Result<String, String>
    where
        FOut: Fn(&str, String) + Send + 'static,
        FExit: Fn(&str, i32) + Send + 'static,
    {
        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows: rows.max(4),
                cols: cols.max(10),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("无法打开 PTY: {e}"))?;

        #[cfg(target_os = "windows")]
        let program = if shell == "cmd" {
            "cmd.exe".to_string()
        } else {
            "powershell.exe".to_string()
        };
        #[cfg(not(target_os = "windows"))]
        let program = match shell {
            "sh" | "bash" | "zsh" => shell.to_string(),
            _ => std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".to_string()),
        };
        let mut cmd = CommandBuilder::new(&program);
        #[cfg(target_os = "windows")]
        if program == "powershell.exe" {
            cmd.arg("-NoLogo");
        }
        if !cwd.trim().is_empty() && Path::new(cwd).is_dir() {
            cmd.cwd(cwd);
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
            let mut map = self.sessions.lock().map_err(|_| "PTY 锁异常")?;
            map.insert(
                id.clone(),
                PtySession {
                    master: pair.master,
                    writer,
                    child,
                },
            );
        }

        let pty_id = id.clone();
        let sessions_arc = self.sessions.clone();

        std::thread::spawn(move || {
            let mut buf = [0u8; 4096];
            let mut pending = Vec::new();
            loop {
                match reader.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        let chunk = decode_utf8_stream(&mut pending, &buf[..n]);
                        if !chunk.is_empty() {
                            on_output(&pty_id, chunk);
                        }
                    }
                }
            }
            if !pending.is_empty() {
                let tail = String::from_utf8_lossy(&pending).to_string();
                on_output(&pty_id, tail);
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
            on_exit(&pty_id, exit_code);
        });

        Ok(id)
    }

    pub fn write(&self, pty_id: &str, data: &str) -> Result<(), String> {
        let mut map = self.sessions.lock().map_err(|_| "PTY 锁异常")?;
        if let Some(session) = map.get_mut(pty_id) {
            session
                .writer
                .write_all(data.as_bytes())
                .map_err(|e| format!("写入终端失败: {e}"))?;
            let _ = session.writer.flush();
        }
        Ok(())
    }

    pub fn resize(&self, pty_id: &str, cols: u16, rows: u16) -> Result<(), String> {
        let map = self.sessions.lock().map_err(|_| "PTY 锁异常")?;
        if let Some(session) = map.get(pty_id) {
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

    pub fn kill(&self, pty_id: &str) -> Result<(), String> {
        let removed = {
            let mut map = self.sessions.lock().map_err(|_| "PTY 锁异常")?;
            map.remove(pty_id)
        };
        if let Some(session) = removed {
            terminate_session(session);
        }
        Ok(())
    }
}

#[cfg(not(desktop))]
#[derive(Clone, Default)]
pub struct PtyManager(crate::workspace_shell::WorkspaceShellManager);

#[cfg(not(desktop))]
impl PtyManager {
    pub fn kill_all(&self) {
        self.0.kill_all();
    }

    pub fn pid(&self, _pty_id: &str) -> Option<u32> {
        None
    }

    pub fn active_count(&self) -> usize {
        self.0.active_count()
    }

    pub fn spawn_with_callbacks<FOut, FExit>(
        &self,
        shell: &str,
        cwd: &str,
        cols: u16,
        rows: u16,
        on_output: FOut,
        on_exit: FExit,
    ) -> Result<String, String>
    where
        FOut: Fn(&str, String) + Send + Sync + 'static,
        FExit: Fn(&str, i32) + Send + Sync + 'static,
    {
        // Defer the very first synchronous banner/prompt emission so the JS caller
        // receives `pty_id` from `pty_spawn` and subscribes to `pty:output:<id>`
        // before the initial prompt arrives. Subsequent keystroke outputs stay instant.
        let out_cb = std::sync::Arc::new(on_output);
        let first_chunk = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(true));
        self.0.spawn_with_callbacks(
            shell,
            cwd,
            cols,
            rows,
            move |pty_id, chunk| {
                if first_chunk.swap(false, std::sync::atomic::Ordering::SeqCst) {
                    let cb = out_cb.clone();
                    let id = pty_id.to_string();
                    std::thread::spawn(move || {
                        std::thread::sleep(std::time::Duration::from_millis(80));
                        cb(&id, chunk);
                    });
                } else {
                    out_cb(pty_id, chunk);
                }
            },
            on_exit,
        )
    }

    pub fn write(&self, pty_id: &str, data: &str) -> Result<(), String> {
        self.0.write(pty_id, data)
    }

    pub fn resize(&self, pty_id: &str, cols: u16, rows: u16) -> Result<(), String> {
        self.0.resize(pty_id, cols, rows)
    }

    pub fn kill(&self, pty_id: &str) -> Result<(), String> {
        self.0.kill(pty_id)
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
    let app_out = app.clone();
    let app_exit = app.clone();

    manager.spawn_with_callbacks(
        &shell,
        &cwd,
        cols,
        rows,
        move |pty_id, chunk| {
            let _ = app_out.emit(&format!("pty:output:{pty_id}"), chunk);
        },
        move |pty_id, exit_code| {
            let _ = app_exit.emit(&format!("pty:exit:{pty_id}"), exit_code);
        },
    )
}

#[tauri::command]
pub fn pty_write(
    pty_id: String,
    data: String,
    manager: tauri::State<'_, PtyManager>,
) -> Result<(), String> {
    manager.write(&pty_id, &data)
}

#[tauri::command]
pub fn pty_resize(
    pty_id: String,
    cols: u16,
    rows: u16,
    manager: tauri::State<'_, PtyManager>,
) -> Result<(), String> {
    manager.resize(&pty_id, cols, rows)
}

#[tauri::command]
pub fn pty_kill(pty_id: String, manager: tauri::State<'_, PtyManager>) -> Result<(), String> {
    manager.kill(&pty_id)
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
