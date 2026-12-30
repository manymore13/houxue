use serde::Serialize;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tokio::sync::Notify;

pub const GIT_CLONE_PROGRESS_EVENT: &str = "git:clone-progress";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GitCloneProgressEvent {
    pub job_id: String,
    pub phase: String,
    pub percent: Option<f64>,
    pub current: Option<u64>,
    pub total: Option<u64>,
    pub received_bytes: Option<u64>,
    pub message: String,
}

/// Handle held by an active `git clone` job so a UI Cancel click can abort it.
#[derive(Clone, Default)]
pub struct CloneCancelToken {
    cancelled: Arc<AtomicBool>,
    notify: Arc<Notify>,
}

impl CloneCancelToken {
    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::SeqCst);
        self.notify.notify_waiters();
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::Relaxed)
    }

    pub async fn cancelled(&self) {
        loop {
            let notified = self.notify.notified();
            if self.is_cancelled() {
                return;
            }
            notified.await;
        }
    }
}

/// Registry of in-flight clone jobs keyed by frontend-assigned `job_id`.
#[derive(Default)]
pub struct GitCloneCancelState {
    jobs: Mutex<HashMap<String, CloneCancelToken>>,
}

impl GitCloneCancelState {
    pub fn register(&self, job_id: &str) -> CloneCancelToken {
        let token = CloneCancelToken::default();
        if let Ok(mut guard) = self.jobs.lock() {
            guard.insert(job_id.to_string(), token.clone());
        }
        token
    }

    pub fn cancel(&self, job_id: &str) -> bool {
        let token = self
            .jobs
            .lock()
            .ok()
            .and_then(|guard| guard.get(job_id).cloned());
        if let Some(tok) = token {
            tok.cancel();
            true
        } else {
            false
        }
    }

    pub fn finish(&self, job_id: &str) {
        if let Ok(mut guard) = self.jobs.lock() {
            guard.remove(job_id);
        }
    }
}

/// RAII guard that removes a registered clone job when the future finishes or drops.
pub struct CloneJobGuard<'a> {
    state: &'a GitCloneCancelState,
    job_id: String,
}

impl<'a> CloneJobGuard<'a> {
    pub fn new(state: &'a GitCloneCancelState, job_id: String) -> Self {
        Self { state, job_id }
    }
}

impl Drop for CloneJobGuard<'_> {
    fn drop(&mut self) {
        self.state.finish(&self.job_id);
    }
}

pub fn make_event(
    job_id: &str,
    phase: &str,
    percent: Option<f64>,
    current: Option<u64>,
    total: Option<u64>,
    received_bytes: Option<u64>,
    message: impl Into<String>,
) -> GitCloneProgressEvent {
    GitCloneProgressEvent {
        job_id: job_id.to_string(),
        phase: phase.to_string(),
        percent: percent.map(|p| p.clamp(0.0, 100.0)),
        current,
        total,
        received_bytes,
        message: message.into(),
    }
}

/// Returns `true` when `line` is a standard `git clone --progress` status line
/// that should update the progress bar instead of polluting the error buffer.
pub fn parse_cli_progress_line(job_id: &str, raw_line: &str) -> Option<GitCloneProgressEvent> {
    let trimmed = raw_line.trim();
    if trimmed.is_empty() {
        return None;
    }

    let stripped = trimmed
        .strip_prefix("remote:")
        .map(str::trim)
        .unwrap_or(trimmed);

    if let Some(rest) = stripped.strip_prefix("Enumerating objects:") {
        let count = parse_leading_u64(rest);
        return Some(make_event(
            job_id,
            "counting",
            None,
            count,
            None,
            None,
            stripped.to_string(),
        ));
    }

    if let Some(rest) = stripped.strip_prefix("Counting objects:") {
        let (percent, cur, total) = parse_percent_and_ratio(rest);
        let overall = percent.map(|p| (p * 0.08).clamp(0.0, 8.0));
        return Some(make_event(
            job_id,
            "counting",
            overall,
            cur,
            total,
            None,
            stripped.to_string(),
        ));
    }

    if let Some(rest) = stripped.strip_prefix("Compressing objects:") {
        let (percent, cur, total) = parse_percent_and_ratio(rest);
        let overall = percent.map(|p| (8.0 + p * 0.12).clamp(8.0, 20.0));
        return Some(make_event(
            job_id,
            "compressing",
            overall,
            cur,
            total,
            None,
            stripped.to_string(),
        ));
    }

    if let Some(rest) = stripped.strip_prefix("Receiving objects:") {
        let (percent, cur, total) = parse_percent_and_ratio(rest);
        let bytes = parse_transferred_bytes(rest);
        let overall = percent.map(|p| (20.0 + p * 0.55).clamp(20.0, 75.0));
        return Some(make_event(
            job_id,
            "receiving",
            overall,
            cur,
            total,
            bytes,
            stripped.to_string(),
        ));
    }

    if let Some(rest) = stripped.strip_prefix("Resolving deltas:") {
        let (percent, cur, total) = parse_percent_and_ratio(rest);
        let overall = percent.map(|p| (75.0 + p * 0.15).clamp(75.0, 90.0));
        return Some(make_event(
            job_id,
            "resolving",
            overall,
            cur,
            total,
            None,
            stripped.to_string(),
        ));
    }

    if let Some(rest) = stripped.strip_prefix("Updating files:") {
        let (percent, cur, total) = parse_percent_and_ratio(rest);
        let overall = percent.map(|p| (90.0 + p * 0.09).clamp(90.0, 99.0));
        return Some(make_event(
            job_id,
            "checking-out",
            overall,
            cur,
            total,
            None,
            stripped.to_string(),
        ));
    }

    if stripped.starts_with("Cloning into ") {
        return Some(make_event(
            job_id,
            "connecting",
            None,
            None,
            None,
            None,
            stripped.to_string(),
        ));
    }

    None
}

fn parse_leading_u64(s: &str) -> Option<u64> {
    let digits: String = s
        .trim_start()
        .chars()
        .take_while(|c| c.is_ascii_digit())
        .collect();
    if digits.is_empty() {
        None
    } else {
        digits.parse().ok()
    }
}

fn parse_percent_and_ratio(s: &str) -> (Option<f64>, Option<u64>, Option<u64>) {
    let percent = s
        .split('%')
        .next()
        .and_then(|head| head.trim().parse::<f64>().ok())
        .map(|p| p.clamp(0.0, 100.0));

    let ratio = s.find('(').and_then(|open| {
        let after = &s[open + 1..];
        let close = after.find(')')?;
        let inner = &after[..close];
        let (a, b) = inner.split_once('/')?;
        let cur = a.trim().parse::<u64>().ok()?;
        let total = b.trim().parse::<u64>().ok()?;
        Some((cur, total))
    });

    match ratio {
        Some((c, t)) => (percent, Some(c), Some(t)),
        None => (percent, None, None),
    }
}

fn parse_transferred_bytes(s: &str) -> Option<u64> {
    // e.g. " 62% (765/1234), 1.45 MiB | 512.00 KiB/s"
    let after_comma = s.split(',').nth(1)?;
    let size_part = after_comma.split('|').next()?.trim();
    let mut parts = size_part.split_whitespace();
    let num: f64 = parts.next()?.parse().ok()?;
    let unit = parts.next()?.to_ascii_lowercase();
    let factor = match unit.as_str() {
        "bytes" | "byte" | "b" => 1.0,
        "kib" => 1024.0,
        "kb" => 1000.0,
        "mib" => 1024.0 * 1024.0,
        "mb" => 1000.0 * 1000.0,
        "gib" => 1024.0 * 1024.0 * 1024.0,
        "gb" => 1000.0 * 1000.0 * 1000.0,
        _ => return None,
    };
    Some((num * factor).max(0.0) as u64)
}

/// Appends an actionable, human-readable hint for common clone failures
/// (network, DNS, timeout, TLS/SSL, proxy, repository/branch not found).
pub fn clone_error_hint(raw_message: &str) -> Option<&'static str> {
    let lower = raw_message.to_lowercase();

    if lower.contains("could not resolve proxy")
        || lower.contains("failed to connect to proxy")
        || lower.contains("proxy connect")
        || lower.contains("proxy authentication")
        || lower.contains("received http code 407")
    {
        return Some("Proxy error. Check your network proxy configuration and try again.");
    }
    if lower.contains("could not resolve host")
        || lower.contains("failed to resolve address")
        || lower.contains("no such host")
        || lower.contains("name or service not known")
        || lower.contains("temporary failure in name resolution")
    {
        return Some("Could not resolve host (DNS). Check your internet connection and repository URL.");
    }
    if lower.contains("timed out")
        || lower.contains("timeout")
        || lower.contains("connection refused")
        || lower.contains("failed to connect")
        || lower.contains("network is unreachable")
        || lower.contains("connection reset")
        || lower.contains("connection was aborted")
        || lower.contains("unexpected disconnect")
        || lower.contains("early eof")
        || lower.contains("empty reply")
        || lower.contains("recv failure")
        || lower.contains("ssl_connect")
    {
        return Some(
            "Network connection failed or timed out. Check your internet connection, VPN, or proxy settings and retry.",
        );
    }
    if lower.contains("certificate") || lower.contains("ssl") || lower.contains("tls") {
        return Some(
            "TLS/SSL certificate verification failed. Check device date/time, proxy interception, or network security settings.",
        );
    }
    if lower.contains("repository not found")
        || (lower.contains("repository") && lower.contains("not found"))
        || lower.contains("404")
    {
        return Some(
            "Repository not found. Verify the URL and ensure your account has access if it is private.",
        );
    }
    if lower.contains("couldn't find remote ref")
        || (lower.contains("remote branch") && lower.contains("not found"))
    {
        return Some("Specified branch was not found on the remote repository.");
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_git_clone_progress_lines() {
        let ev = parse_cli_progress_line("job1", "remote: Enumerating objects: 1234, done.")
            .expect("enumerating");
        assert_eq!(ev.phase, "counting");
        assert_eq!(ev.current, Some(1234));
        assert_eq!(ev.percent, None);

        let ev = parse_cli_progress_line("job1", "remote: Counting objects:  50% (617/1234)")
            .expect("counting");
        assert_eq!(ev.phase, "counting");
        assert_eq!(ev.current, Some(617));
        assert_eq!(ev.total, Some(1234));
        assert_eq!(ev.percent, Some(4.0));

        let ev = parse_cli_progress_line(
            "job1",
            "Receiving objects:  60% (740/1234), 1.50 MiB | 512.00 KiB/s",
        )
        .expect("receiving");
        assert_eq!(ev.phase, "receiving");
        assert_eq!(ev.current, Some(740));
        assert_eq!(ev.total, Some(1234));
        assert_eq!(ev.received_bytes, Some((1.50 * 1024.0 * 1024.0) as u64));
        assert_eq!(ev.percent, Some(53.0));

        let ev = parse_cli_progress_line("job1", "Resolving deltas: 100% (300/300), done.")
            .expect("resolving");
        assert_eq!(ev.phase, "resolving");
        assert_eq!(ev.percent, Some(90.0));

        let ev = parse_cli_progress_line("job1", "Updating files:  50% (25/50)")
            .expect("updating");
        assert_eq!(ev.phase, "checking-out");
        assert_eq!(ev.current, Some(25));
        assert_eq!(ev.total, Some(50));
        assert_eq!(ev.percent, Some(94.5));

        assert!(parse_cli_progress_line("job1", "fatal: unable to access 'https://...'").is_none());
    }

    #[test]
    fn classifies_network_and_dns_errors() {
        assert!(clone_error_hint("fatal: unable to access: Could not resolve host: github.com")
            .unwrap()
            .contains("DNS"));
        assert!(clone_error_hint("fatal: Failed to connect to github.com port 443: Timed out")
            .unwrap()
            .contains("timed out"));
        assert!(clone_error_hint("SSL certificate problem: unable to get local issuer certificate")
            .unwrap()
            .contains("TLS/SSL"));
        assert!(clone_error_hint("fatal: repository 'https://github.com/a/b.git/' not found")
            .unwrap()
            .contains("not found"));
        assert!(clone_error_hint("some unrelated error").is_none());
    }
}
