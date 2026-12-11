# Security Policy

## Supported Versions

| Version | Supported |
| --- | :---: |
| `0.2.x` (latest) | ✅ |
| `0.1.x` | ❌ |

## Handling of Secrets and Local Data

Houxue is local-first: it has no account system, no telemetry and no backend.
Keep the following in mind when reporting or reviewing a security issue:

- **Git credentials** are stored in `git_credentials.json` in the app config
  directory (`%APPDATA%\com.houxue.app\` on Windows). They are **not**
  encrypted: the same file is read by the desktop CLI engine and the Android
  libgit2 engine, and a portable keyring would break the mobile build. On Unix
  the file is written with mode `0600`; on Windows the `%APPDATA%` profile ACL
  limits it to the current user. Treat a copied profile directory as a leaked
  token, and revoke the PAT at the provider if that happens.
- **`git` processes** receive the token as an `http.<scope>.extraheader` value
  through `GIT_CONFIG_*` environment variables, never as a command-line
  argument, so it does not appear in process listings. It still exists in the
  process environment while `fetch`/`pull`/`push`/`clone` runs.
- **Markdown/HTML preview** sanitises raw HTML and blocks non-`asset:`/`http(s)`
  URLs before injecting content. The HTML preview server binds to `127.0.0.1`
  on an ephemeral port and serves the open workspace root to any local process
  that can reach that port; do not run the app on a shared/multi-user host.
- **Updater**: OTA packages are verified with the Tauri Minisign public key
  configured in `tauri.conf.json`. Builds that still carry the placeholder key
  cannot install updates and fall back to the GitHub Releases page.

## Reporting a Vulnerability

If you discover a security vulnerability in **Houxue (厚雪)** (for example, path traversal, command injection in Git/PTY handling, or XSS in Markdown/HTML preview), please **do not** open a public GitHub issue.

Instead, report it privately via:

1. **GitHub Security Advisories** ("Report a vulnerability" under the Security tab), or
2. Email **manymore13@qq.com** with the subject `[Security] Houxue: <short summary>`.

Please include:
- A clear description of the vulnerability and potential impact
- Steps to reproduce or a minimal proof of concept
- Affected OS and Houxue version

We will acknowledge receipt within 48 hours and work with you on a coordinated fix and disclosure.
