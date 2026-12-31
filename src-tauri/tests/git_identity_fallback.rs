//! End-to-end tests for desktop CLI Git author identity fallback (`git_identity.json`).
//!
//! Lives in its own integration test binary so it runs in a fresh process where
//! `GIT_CONFIG_NOSYSTEM`, `GIT_CONFIG_GLOBAL`, and `git_credentials::configure_identity_path`
//! can be isolated without affecting other tests or the host's real Git config.

#![cfg(not(any(target_os = "android", target_os = "ios")))]

use houxue_lib::git::{
    git_commit, git_create_tag, git_init, git_merge, git_remote_op, git_stage, git_stash_push,
};
use houxue_lib::git_credentials::{configure_identity_path, save_identity_to_path};
use std::fs;
use std::path::Path;
use std::process::Command;
use uuid::Uuid;

fn git_cmd(cwd: &Path, args: &[&str]) -> String {
    let output = Command::new("git")
        .args(args)
        .current_dir(cwd)
        .output()
        .expect("git must be installed");
    assert!(
        output.status.success(),
        "git {:?} failed in {:?}: {}",
        args,
        cwd,
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8_lossy(&output.stdout).trim().to_string()
}

#[tokio::test]
async fn desktop_git_commands_use_saved_identity_only_when_missing() {
    let base = std::env::temp_dir().join(format!("houxue-id-e2e-{}", Uuid::new_v4()));
    fs::create_dir_all(&base).unwrap();

    // Isolate Git config completely so host ~/.gitconfig cannot mask missing identity.
    let empty_global = base.join("empty.gitconfig");
    fs::write(&empty_global, "").unwrap();
    std::env::set_var("GIT_CONFIG_NOSYSTEM", "1");
    std::env::set_var("GIT_CONFIG_GLOBAL", &empty_global);
    std::env::remove_var("GIT_AUTHOR_NAME");
    std::env::remove_var("GIT_AUTHOR_EMAIL");
    std::env::remove_var("GIT_COMMITTER_NAME");
    std::env::remove_var("GIT_COMMITTER_EMAIL");

    // Wire up a real git_identity.json via the exact startup API used by lib.rs.
    let identity_path = base.join("git_identity.json");
    save_identity_to_path(&identity_path, "Fallback User", "fallback@example.com").unwrap();
    configure_identity_path(identity_path);

    // 1. Completely unconfigured repo: commit, amend, stash, annotated tag, and merge all succeed.
    let repo = base.join("repo");
    fs::create_dir_all(&repo).unwrap();
    let root = repo.to_string_lossy().to_string();
    git_init(root.clone()).await.unwrap();
    git_cmd(&repo, &["checkout", "-b", "main"]);

    fs::write(repo.join("a.txt"), "one").unwrap();
    git_stage(root.clone(), vec!["a.txt".to_string()]).await.unwrap();
    git_commit(root.clone(), "initial commit".to_string(), false)
        .await
        .unwrap();
    assert_eq!(
        git_cmd(&repo, &["log", "-1", "--format=%an <%ae> | %cn <%ce>"]),
        "Fallback User <fallback@example.com> | Fallback User <fallback@example.com>"
    );

    // Commit with an explicit original author, then amend without local config:
    // original author MUST be preserved while committer falls back to git_identity.json.
    fs::write(repo.join("b.txt"), "two").unwrap();
    git_cmd(&repo, &["add", "b.txt"]);
    let status = Command::new("git")
        .env("GIT_AUTHOR_NAME", "Original Author")
        .env("GIT_AUTHOR_EMAIL", "orig@example.com")
        .env("GIT_COMMITTER_NAME", "Original Author")
        .env("GIT_COMMITTER_EMAIL", "orig@example.com")
        .args(["commit", "-m", "authored externally"])
        .current_dir(&repo)
        .status()
        .unwrap();
    assert!(status.success());

    git_commit(root.clone(), "amended message".to_string(), true)
        .await
        .unwrap();
    assert_eq!(
        git_cmd(&repo, &["log", "-1", "--format=%an <%ae> | %cn <%ce>"]),
        "Original Author <orig@example.com> | Fallback User <fallback@example.com>"
    );

    // Stash push works without local config.
    fs::write(repo.join("a.txt"), "dirty").unwrap();
    git_stash_push(root.clone(), Some("wip".to_string()), Some(false))
        .await
        .unwrap();
    assert_eq!(
        git_cmd(&repo, &["log", "-1", "--format=%an <%ae>", "stash@{0}"]),
        "Fallback User <fallback@example.com>"
    );

    // Annotated tag works without local config.
    git_create_tag(
        root.clone(),
        "v1.0.0".to_string(),
        None,
        Some("release note".to_string()),
        false,
    )
    .await
    .unwrap();
    assert!(
        git_cmd(&repo, &["cat-file", "-p", "v1.0.0"])
            .contains("tagger Fallback User <fallback@example.com>"),
        "annotated tag should use fallback tagger"
    );

    // Non-interactive merge (--no-ff) creates a merge commit using fallback identity.
    git_cmd(&repo, &["checkout", "-b", "feat"]);
    fs::write(repo.join("feat.txt"), "feat").unwrap();
    git_stage(root.clone(), vec!["feat.txt".to_string()]).await.unwrap();
    git_commit(root.clone(), "feat commit".to_string(), false)
        .await
        .unwrap();
    git_cmd(&repo, &["checkout", "main"]);
    fs::write(repo.join("main.txt"), "main").unwrap();
    git_stage(root.clone(), vec!["main.txt".to_string()]).await.unwrap();
    git_commit(root.clone(), "main commit".to_string(), false)
        .await
        .unwrap();
    git_merge(
        root.clone(),
        "feat".to_string(),
        Some(true),
        Some(false),
        Some(false),
        Some(false),
    )
    .await
    .unwrap();
    assert_eq!(
        git_cmd(&repo, &["log", "-1", "--format=%an <%ae>"]),
        "Fallback User <fallback@example.com>"
    );

    // Pull creating a merge commit from a local bare remote uses fallback identity.
    let bare = base.join("remote.git");
    git_cmd(&base, &["init", "--bare", bare.to_str().unwrap()]);
    git_cmd(&repo, &["remote", "add", "origin", bare.to_str().unwrap()]);
    git_cmd(&repo, &["push", "-u", "origin", "main"]);
    git_cmd(&bare, &["symbolic-ref", "HEAD", "refs/heads/main"]);

    let other = base.join("other");
    git_cmd(
        &base,
        &["clone", "-b", "main", bare.to_str().unwrap(), other.to_str().unwrap()],
    );
    git_cmd(&other, &["config", "user.name", "Remote User"]);
    git_cmd(&other, &["config", "user.email", "remote@example.com"]);
    fs::write(other.join("remote.txt"), "remote").unwrap();
    git_cmd(&other, &["add", "remote.txt"]);
    git_cmd(&other, &["commit", "-m", "remote commit"]);
    git_cmd(&other, &["push", "origin", "main"]);

    // Make local main diverge so `git pull` must create a merge commit.
    fs::write(repo.join("local.txt"), "local").unwrap();
    git_stage(root.clone(), vec!["local.txt".to_string()]).await.unwrap();
    git_commit(root.clone(), "local commit".to_string(), false)
        .await
        .unwrap();
    git_cmd(&repo, &["config", "pull.rebase", "false"]);
    git_remote_op(root.clone(), "pull".to_string()).await.unwrap();
    assert_eq!(
        git_cmd(&repo, &["log", "-1", "--format=%an <%ae>"]),
        "Fallback User <fallback@example.com>"
    );

    // 2. Partial local config (only user.name): keeps local name, fills only missing email.
    let partial = base.join("partial");
    fs::create_dir_all(&partial).unwrap();
    let partial_root = partial.to_string_lossy().to_string();
    git_init(partial_root.clone()).await.unwrap();
    git_cmd(&partial, &["config", "user.name", "Local Name"]);
    fs::write(partial.join("p.txt"), "partial").unwrap();
    git_stage(partial_root.clone(), vec!["p.txt".to_string()])
        .await
        .unwrap();
    git_commit(partial_root, "partial config commit".to_string(), false)
        .await
        .unwrap();
    assert_eq!(
        git_cmd(&partial, &["log", "-1", "--format=%an <%ae>"]),
        "Local Name <fallback@example.com>"
    );

    // 3. Full local config: local config completely wins over fallback.
    let full = base.join("full");
    fs::create_dir_all(&full).unwrap();
    let full_root = full.to_string_lossy().to_string();
    git_init(full_root.clone()).await.unwrap();
    git_cmd(&full, &["config", "user.name", "Local Full"]);
    git_cmd(&full, &["config", "user.email", "local@example.com"]);
    fs::write(full.join("f.txt"), "full").unwrap();
    git_stage(full_root.clone(), vec!["f.txt".to_string()])
        .await
        .unwrap();
    git_commit(full_root, "full config commit".to_string(), false)
        .await
        .unwrap();
    assert_eq!(
        git_cmd(&full, &["log", "-1", "--format=%an <%ae>"]),
        "Local Full <local@example.com>"
    );

    let _ = fs::remove_dir_all(&base);
}
