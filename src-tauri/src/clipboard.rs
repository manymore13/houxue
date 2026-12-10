//! Native clipboard access for the custom right-click menu.
//!
//! WebView2 refuses `navigator.clipboard.readText()` without a permission it
//! never prompts for, so the "Paste" item of the in-app context menu silently
//! did nothing (its error was swallowed). Reading the Win32 clipboard directly
//! keeps Cut / Copy / Paste usable on the desktop build without pulling in an
//! extra Tauri plugin.

/// Reads plain text from the system clipboard.
#[tauri::command]
pub fn read_clipboard_text() -> Result<String, String> {
    platform::read_text()
}

#[cfg(target_os = "windows")]
mod platform {
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
    };
    use windows_sys::Win32::System::Memory::{GlobalLock, GlobalUnlock};
    use std::time::Duration;

    /// `CF_UNICODETEXT` from Win32; `windows-sys` exports it under `Win32::System::Ole`.
    const CF_UNICODETEXT: u32 = 13;

    pub fn read_text() -> Result<String, String> {
        // The clipboard is a shared OS resource: another process may hold it for
        // a few milliseconds, so retry briefly before reporting failure.
        let mut opened = false;
        for _ in 0..8 {
            // SAFETY: passing a null owner is allowed; the call only touches the
            // global clipboard state.
            if unsafe { OpenClipboard(std::ptr::null_mut()) } != 0 {
                opened = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(12));
        }
        if !opened {
            return Err("剪贴板被其他程序占用，请稍后重试".to_string());
        }

        let result = unsafe { read_locked() };
        // SAFETY: the clipboard was opened above and is released exactly once.
        unsafe { CloseClipboard() };
        result
    }

    unsafe fn read_locked() -> Result<String, String> {
        if IsClipboardFormatAvailable(CF_UNICODETEXT) == 0 {
            return Err("剪贴板里没有文本内容".to_string());
        }
        let handle = GetClipboardData(CF_UNICODETEXT);
        if handle.is_null() {
            return Err("无法读取剪贴板内容".to_string());
        }
        let ptr = GlobalLock(handle);
        if ptr.is_null() {
            return Err("无法锁定剪贴板内容".to_string());
        }

        let wide = ptr as *const u16;
        let mut len = 0usize;
        while *wide.add(len) != 0 {
            len += 1;
        }
        let text = String::from_utf16_lossy(std::slice::from_raw_parts(wide, len));

        GlobalUnlock(handle);
        Ok(text)
    }
}

#[cfg(not(target_os = "windows"))]
mod platform {
    /// macOS / Linux keep using `navigator.clipboard` from the web layer, which
    /// those webviews support (unlike WebView2).
    pub fn read_text() -> Result<String, String> {
        Err("当前平台请使用 Ctrl+V 粘贴".to_string())
    }
}
