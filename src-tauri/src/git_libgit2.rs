//! In-process Git engine backed by libgit2 (`git2` crate).
//!
//! Mobile targets cannot shell out to a system `git` binary, so every command
//! exposed by [`crate::git`] needs a libgit2 counterpart here. The Windows
//! desktop build keeps using the CLI implementation; both are expected to
//! satisfy the same behaviour tests.

use git2::Repository;
use std::path::Path;

/// Sanity check that libgit2 is linked and can create a repository.
pub fn engine_probe() -> Result<String, String> {
    let dir = std::env::temp_dir().join(format!(
        "houxue-libgit2-probe-{}-{}",
        std::process::id(),
        uuid::Uuid::new_v4()
    ));
    let _ = std::fs::remove_dir_all(&dir);

    let repo =
        Repository::init(&dir).map_err(|e| format!("libgit2 init failed: {e}"))?;
    let gitdir = repo.path().to_string_lossy().to_string();
    drop(repo);
    let _ = std::fs::remove_dir_all(&dir);
    Ok(gitdir)
}

/// True when `path` is inside a Git work tree.
pub fn is_repository(path: &Path) -> bool {
    Repository::discover(path).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_libgit2_and_creates_repository() {
        let gitdir = engine_probe().expect("libgit2 probe failed");
        assert!(gitdir.ends_with(".git/") || gitdir.ends_with(".git\\"));
    }

    #[test]
    fn detects_repository_presence() {
        let dir = std::env::temp_dir().join(format!(
            "houxue-libgit2-detect-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        assert!(!is_repository(&dir));

        Repository::init(&dir).unwrap();
        assert!(is_repository(&dir));

        let _ = std::fs::remove_dir_all(&dir);
    }
}
