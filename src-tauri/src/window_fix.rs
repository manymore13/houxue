//! Windows borderless (`decorations: false`) multi-monitor maximize fix.
//!
//! On Windows, when a frameless window is maximized on a multi-monitor setup
//! (especially with mixed DPI scaling or differing resolutions such as
//! 2560x1600@200% + 1920x1080@100%), `tao`'s `WM_GETMINMAXINFO` handler does
//! not populate `ptMaxPosition` / `ptMaxSize` for the target monitor's work
//! area. Windows then falls back to the primary monitor's dimensions plus
//! invisible sizing borders, causing the maximized window to clip and bleed
//! onto the adjacent screen.
//!
//! Installing a Win32 subclass that fills `ptMaxPosition`, `ptMaxSize`, and
//! `ptMaxTrackSize` from the current monitor's `rcWork` ensures the maximized
//! frame stays strictly within the active monitor's work area.

#[cfg(target_os = "windows")]
use tauri::{PhysicalPosition, PhysicalSize, WebviewWindow};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RectBounds {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MaxInfo {
    pub max_pos_x: i32,
    pub max_pos_y: i32,
    pub max_size_x: i32,
    pub max_size_y: i32,
}

/// Computes `MINMAXINFO.ptMaxPosition` (relative to the monitor origin) and
/// `MINMAXINFO.ptMaxSize` from a monitor's full rect and work-area rect.
pub fn compute_max_info(monitor: RectBounds, work: RectBounds) -> MaxInfo {
    MaxInfo {
        max_pos_x: work.left - monitor.left,
        max_pos_y: work.top - monitor.top,
        max_size_x: (work.right - work.left).max(0),
        max_size_y: (work.bottom - work.top).max(0),
    }
}

/// Clamps an initial window size so it never starts larger than its monitor's
/// work area (which otherwise causes the window to straddle two monitors on
/// high-DPI laptop screens like 2560x1600 @ 200%).
pub fn clamp_initial_window_rect(
    win_w: i32,
    win_h: i32,
    work: RectBounds,
) -> Option<(i32, i32, i32, i32)> {
    let work_w = (work.right - work.left).max(1);
    let work_h = (work.bottom - work.top).max(1);

    if win_w <= work_w && win_h <= work_h {
        return None;
    }

    let margin_x = if work_w > 64 { 32 } else { 0 };
    let margin_y = if work_h > 64 { 32 } else { 0 };
    let new_w = win_w.min(work_w - margin_x).max(1);
    let new_h = win_h.min(work_h - margin_y).max(1);
    let new_x = work.left + (work_w - new_w) / 2;
    let new_y = work.top + (work_h - new_h) / 2;

    Some((new_x, new_y, new_w, new_h))
}

#[cfg(target_os = "windows")]
mod imp {
    use super::*;
    use std::mem::size_of;
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{MINMAXINFO, WM_GETMINMAXINFO};

    const SUBCLASS_ID: usize = 0x4858_5545; // "HXUE"

    unsafe extern "system" fn window_subclass_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _uid_subclass: usize,
        _dw_ref_data: usize,
    ) -> LRESULT {
        let res = DefSubclassProc(hwnd, msg, wparam, lparam);

        if msg == WM_GETMINMAXINFO && lparam != 0 {
            let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
            if !monitor.is_null() {
                let mut info: MONITORINFO = std::mem::zeroed();
                info.cbSize = size_of::<MONITORINFO>() as u32;
                if GetMonitorInfoW(monitor, &mut info) != 0 {
                    let computed = compute_max_info(
                        RectBounds {
                            left: info.rcMonitor.left,
                            top: info.rcMonitor.top,
                            right: info.rcMonitor.right,
                            bottom: info.rcMonitor.bottom,
                        },
                        RectBounds {
                            left: info.rcWork.left,
                            top: info.rcWork.top,
                            right: info.rcWork.right,
                            bottom: info.rcWork.bottom,
                        },
                    );

                    let mmi = &mut *(lparam as *mut MINMAXINFO);
                    mmi.ptMaxPosition.x = computed.max_pos_x;
                    mmi.ptMaxPosition.y = computed.max_pos_y;
                    mmi.ptMaxSize.x = computed.max_size_x;
                    mmi.ptMaxSize.y = computed.max_size_y;
                    if mmi.ptMaxTrackSize.x > 0 && mmi.ptMaxTrackSize.x < computed.max_size_x {
                        mmi.ptMaxTrackSize.x = computed.max_size_x;
                    }
                    if mmi.ptMaxTrackSize.y > 0 && mmi.ptMaxTrackSize.y < computed.max_size_y {
                        mmi.ptMaxTrackSize.y = computed.max_size_y;
                    }
                    return 0;
                }
            }
        }

        res
    }

    pub fn install(window: &WebviewWindow) {
        let Ok(raw_hwnd) = window.hwnd() else {
            return;
        };
        let hwnd = raw_hwnd.0 as HWND;

        unsafe {
            let _ = SetWindowSubclass(hwnd, Some(window_subclass_proc), SUBCLASS_ID, 0);

            // Clamp initial window size if it exceeds the current monitor's work area
            // (e.g. 1360x860 logical on a 2560x1600@200% = 1280x800 logical laptop screen).
            let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
            if !monitor.is_null() {
                let mut info: MONITORINFO = std::mem::zeroed();
                info.cbSize = size_of::<MONITORINFO>() as u32;
                if GetMonitorInfoW(monitor, &mut info) != 0 {
                    if let Ok(outer_size) = window.outer_size() {
                        let work = RectBounds {
                            left: info.rcWork.left,
                            top: info.rcWork.top,
                            right: info.rcWork.right,
                            bottom: info.rcWork.bottom,
                        };
                        if let Some((x, y, w, h)) = clamp_initial_window_rect(
                            outer_size.width as i32,
                            outer_size.height as i32,
                            work,
                        ) {
                            let _ = window.set_size(PhysicalSize::new(w as u32, h as u32));
                            let _ = window.set_position(PhysicalPosition::new(x, y));
                        }
                    }
                }
            }
        }
    }
}

#[cfg(target_os = "windows")]
pub fn install_window_fix(window: &WebviewWindow) {
    imp::install(window);
}

#[cfg(not(target_os = "windows"))]
pub fn install_window_fix(_window: &tauri::WebviewWindow) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_max_info_for_primary_and_secondary_monitors() {
        // Primary: 2560x1600 @ 200% with bottom taskbar (96px physical)
        let primary = compute_max_info(
            RectBounds {
                left: 0,
                top: 0,
                right: 2560,
                bottom: 1600,
            },
            RectBounds {
                left: 0,
                top: 0,
                right: 2560,
                bottom: 1504,
            },
        );
        assert_eq!(
            primary,
            MaxInfo {
                max_pos_x: 0,
                max_pos_y: 0,
                max_size_x: 2560,
                max_size_y: 1504,
            }
        );

        // Secondary to the right: X=[2560..4480], 1920x1080 @ 100% with 48px taskbar
        let secondary = compute_max_info(
            RectBounds {
                left: 2560,
                top: 0,
                right: 4480,
                bottom: 1080,
            },
            RectBounds {
                left: 2560,
                top: 0,
                right: 4480,
                bottom: 1032,
            },
        );
        assert_eq!(
            secondary,
            MaxInfo {
                max_pos_x: 0,
                max_pos_y: 0,
                max_size_x: 1920,
                max_size_y: 1032,
            }
        );

        // Monitor with left-docked taskbar (80px)
        let left_bar = compute_max_info(
            RectBounds {
                left: -1920,
                top: 0,
                right: 0,
                bottom: 1080,
            },
            RectBounds {
                left: -1840,
                top: 0,
                right: 0,
                bottom: 1080,
            },
        );
        assert_eq!(
            left_bar,
            MaxInfo {
                max_pos_x: 80,
                max_pos_y: 0,
                max_size_x: 1840,
                max_size_y: 1080,
            }
        );
    }

    #[test]
    fn clamps_oversized_initial_window_into_work_area() {
        let work = RectBounds {
            left: 0,
            top: 0,
            right: 2560,
            bottom: 1504,
        };
        // 1360x860 logical at 200% DPI = 2720x1720 physical > 2560x1504
        let clamped = clamp_initial_window_rect(2720, 1720, work);
        assert_eq!(clamped, Some((16, 16, 2528, 1472)));

        // Already fits inside work area
        assert_eq!(clamp_initial_window_rect(1920, 1080, work), None);
    }
}
