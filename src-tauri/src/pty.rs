use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

struct PtySession {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn portable_pty::Child + Send + Sync>,
}

#[derive(Clone, Default)]
pub struct PtyManager {
    sessions: Arc<Mutex<HashMap<String, PtySession>>>,
}

impl PtyManager {
    pub fn kill_all(&self) {
        if let Ok(mut map) = self.sessions.lock() {
            for (_, mut session) in map.drain() {
                let _ = session.child.kill();
            }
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
    if !cwd.trim().is_empty() {
        cmd.cwd(&cwd);
    }

    let child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("启动终端失败 ({program}): {e}"))?;
    drop(pair.slave);

    let mut reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| format!("克隆 PTY reader 失败: {e}"))?;
    let writer = pair
        .master
        .take_writer()
        .map_err(|e| format!("获取 PTY writer 失败: {e}"))?;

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
        loop {
            match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let chunk = String::from_utf8_lossy(&buf[..n]).to_string();
                    let _ = app_handle.emit(&format!("pty:output:{pty_id}"), chunk);
                }
            }
        }
        if let Ok(mut map) = sessions_arc.lock() {
            map.remove(&pty_id);
        }
        let _ = app_handle.emit(&format!("pty:exit:{pty_id}"), 0);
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
    let mut map = manager.sessions.lock().map_err(|_| "PTY 锁异常")?;
    if let Some(mut session) = map.remove(&pty_id) {
        let _ = session.child.kill();
    }
    Ok(())
}
