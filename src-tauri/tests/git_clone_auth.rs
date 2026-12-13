//! Verifies that `git_clone` authenticates private HTTPS remotes with the token
//! stored under Settings → Git, and that the token never survives in
//! `.git/config`.
//!
//! The remote is a dumb-HTTP git server with Basic auth running in-process, so
//! the test needs no network and no external fixture.

use houxue_lib::git::git_clone;
use houxue_lib::git_credentials::{configure_credentials_path, save_credential_to_path};
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Duration;
use uuid::Uuid;

const USERNAME: &str = "alice";
const TOKEN: &str = "tok-9f2c-secret";

fn temp_dir(label: &str) -> PathBuf {
    let path = std::env::temp_dir().join(format!("houxue-clone-auth-{label}-{}", Uuid::new_v4()));
    fs::create_dir_all(&path).expect("create temp dir");
    path
}

fn run_git(dir: &Path, args: &[&str]) {
    let output = Command::new("git")
        .current_dir(dir)
        .env("GIT_AUTHOR_NAME", "Houxue Test")
        .env("GIT_AUTHOR_EMAIL", "test@example.com")
        .env("GIT_COMMITTER_NAME", "Houxue Test")
        .env("GIT_COMMITTER_EMAIL", "test@example.com")
        .args(args)
        .output()
        .expect("run git");
    assert!(
        output.status.success(),
        "git {:?} failed: {}",
        args,
        String::from_utf8_lossy(&output.stderr)
    );
}

/// Bare repository that a dumb HTTP client can clone (needs `update-server-info`).
fn make_bare_repo(sandbox: &Path) -> PathBuf {
    let work = sandbox.join("work");
    let bare = sandbox.join("repo.git");
    fs::create_dir_all(&work).expect("create work dir");

    run_git(&work, &["init", "-q"]);
    fs::write(work.join("a.txt"), "hello from the private repo\n").expect("write file");
    run_git(&work, &["add", "a.txt"]);
    run_git(&work, &["commit", "-q", "-m", "init"]);

    let bare_str = bare.to_string_lossy().to_string();
    run_git(sandbox, &["clone", "-q", "--bare", "work", &bare_str]);
    run_git(&bare, &["update-server-info"]);
    fs::remove_dir_all(&work).ok();
    bare
}

fn expected_authorization() -> String {
    // base64("alice:tok-9f2c-secret")
    use base64::Engine;
    let raw = format!("{USERNAME}:{TOKEN}");
    format!(
        "Basic {}",
        base64::engine::general_purpose::STANDARD.encode(raw.as_bytes())
    )
}

fn write_response(
    stream: &mut TcpStream,
    status: &str,
    body: &[u8],
    extra_header: Option<&str>,
    keep_alive: bool,
) -> std::io::Result<()> {
    let mut head = format!(
        "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: {}\r\nContent-Type: application/octet-stream\r\n",
        body.len(),
        if keep_alive { "keep-alive" } else { "close" }
    );
    if let Some(header) = extra_header {
        // Header blocks must end with exactly one blank line: the caller passes
        // the header without a trailing CRLF.
        head.push_str(header.trim_end());
        head.push_str("\r\n");
    }
    head.push_str("\r\n");
    stream.write_all(head.as_bytes())?;
    stream.write_all(body)?;
    stream.flush()
}

/// Serves every request that arrives on the connection.
///
/// Two details matter for `git`'s libcurl client, and both used to make this
/// test flaky with `Recv failure: Connection was aborted`:
///
/// * the accepted socket must be put back into blocking mode — on Windows it
///   inherits `O_NONBLOCK` from the listener, so the read returns `WouldBlock`
///   immediately and the handler closed the connection while the response was
///   still in flight;
/// * the connection is kept alive across requests, because a socket that is
///   closed right after `write_all` can reach the client as an RST instead of a
///   clean end of response.
fn handle(mut stream: TcpStream, root: &Path) {
    if stream.set_nonblocking(false).is_err() {
        return;
    }
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let Ok(read_half) = stream.try_clone() else {
        return;
    };
    let mut reader = BufReader::new(read_half);

    loop {
        let mut request_line = String::new();
        match reader.read_line(&mut request_line) {
            Ok(0) | Err(_) => return,
            Ok(_) => {}
        }
        if request_line.trim().is_empty() {
            return;
        }

        let mut authorized = false;
        let mut client_closes = false;
        loop {
            let mut header = String::new();
            match reader.read_line(&mut header) {
                Ok(0) | Err(_) => return,
                Ok(_) => {}
            }
            let trimmed = header.trim_end();
            if trimmed.is_empty() {
                break;
            }
            if let Some((name, value)) = trimmed.split_once(':') {
                if name.eq_ignore_ascii_case("authorization") {
                    authorized = value.trim() == expected_authorization();
                } else if name.eq_ignore_ascii_case("connection") {
                    client_closes = value.trim().eq_ignore_ascii_case("close");
                }
            }
        }

        if !authorized {
            let _ = write_response(
                &mut stream,
                "401 Unauthorized",
                b"auth required",
                Some("WWW-Authenticate: Basic realm=\"houxue-test\""),
                !client_closes,
            );
            if client_closes {
                return;
            }
            continue;
        }

        // `GET /repo.git/info/refs?service=git-upload-pack` → serve `info/refs`;
        // git then falls back to the dumb protocol, which is what this server
        // speaks.
        let raw_path = request_line.split_whitespace().nth(1).unwrap_or("/");
        let no_query = raw_path.split('?').next().unwrap_or("/");
        let rel = no_query
            .trim_start_matches('/')
            .strip_prefix("repo.git/")
            .unwrap_or("");

        let response = if rel.is_empty() || rel.contains("..") {
            Err(())
        } else {
            fs::read(root.join(rel)).map_err(|_| ())
        };

        let wrote = match response {
            Ok(bytes) => write_response(&mut stream, "200 OK", &bytes, None, !client_closes),
            Err(()) => write_response(
                &mut stream,
                "404 Not Found",
                b"not found",
                None,
                !client_closes,
            ),
        };
        if wrote.is_err() || client_closes {
            return;
        }
    }
}

/// Serves `root` over HTTP with Basic auth; returns the clone URL and a stop flag.
///
/// Each accepted connection gets its own thread: libcurl opens a second
/// connection while the first one is still being served, and a serial accept
/// loop left that second request hanging until the client aborted it.
fn spawn_server(root: PathBuf) -> (String, Arc<AtomicBool>) {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind test server");
    let port = listener.local_addr().expect("local addr").port();
    let stop = Arc::new(AtomicBool::new(false));
    let stop_flag = Arc::clone(&stop);
    let root = Arc::new(root);
    listener
        .set_nonblocking(true)
        .expect("nonblocking listener");

    thread::spawn(move || {
        while !stop_flag.load(Ordering::Relaxed) {
            match listener.accept() {
                Ok((stream, _)) => {
                    let root = Arc::clone(&root);
                    thread::spawn(move || handle(stream, root.as_ref()));
                }
                Err(_) => thread::sleep(Duration::from_millis(5)),
            }
        }
    });

    (format!("http://127.0.0.1:{port}/repo.git"), stop)
}

#[tokio::test]
async fn clone_uses_saved_token_and_scrubs_origin() {
    let sandbox = temp_dir("auth");
    let bare = make_bare_repo(&sandbox);
    let (url, stop) = spawn_server(bare);

    // 1) Without a stored credential the clone must fail fast (no interactive
    //    prompt) and tell the user where to add the token.
    let anon_target = sandbox.join("clone-anonymous");
    let err = git_clone(
        url.clone(),
        anon_target.to_string_lossy().to_string(),
        None,
    )
    .await
    .expect_err("clone without credentials must fail");
    assert!(
        !anon_target.exists() || fs::read_dir(&anon_target).map(|mut d| d.next().is_none()).unwrap_or(false),
        "anonymous clone must not leave a checkout: {err}"
    );
    assert!(
        err.contains("Settings → Git"),
        "failure should point at Git settings, got: {err}"
    );

    // 2) With the token saved the same clone succeeds.
    let credentials_path = sandbox.join("git_credentials.json");
    save_credential_to_path(&credentials_path, &url, USERNAME, TOKEN).expect("save credential");
    configure_credentials_path(credentials_path);

    let authed_target = sandbox.join("clone-authed");
    let cloned = git_clone(
        url,
        authed_target.to_string_lossy().to_string(),
        None,
    )
    .await
    .expect("clone with saved token must succeed");

    assert!(
        Path::new(&cloned).join("a.txt").exists(),
        "cloned work tree is missing files: {cloned}"
    );

    // 3) The token was only used for transport: origin is rewritten to the clean URL.
    let config = fs::read_to_string(Path::new(&cloned).join(".git").join("config"))
        .expect("read cloned config");
    assert!(
        !config.contains(TOKEN),
        "token leaked into .git/config:\n{config}"
    );
    assert!(
        !config.contains(&format!("{USERNAME}:")),
        "username leaked into origin URL:\n{config}"
    );
    assert!(
        config.contains("127.0.0.1"),
        "origin should still point at the remote:\n{config}"
    );

    stop.store(true, Ordering::Relaxed);
    fs::remove_dir_all(&sandbox).ok();
}
