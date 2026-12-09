# OTA Auto-Update Setup & Release Guide

Houxue uses Tauri's official `tauri-plugin-updater` with Minisign cryptographic signatures and GitHub Releases (`latest.json`) for in-app OTA updates.

## 1. One-Time Signing Key Setup (Maintainers)

1. Generate a Minisign keypair locally:

   ```bash
   npx tauri signer generate -w ~/.tauri/houxue.key
   ```

   Keep `~/.tauri/houxue.key` and its password strictly private. Never commit the private key to Git.

2. Copy the generated **public key** (`~/.tauri/houxue.key.pub`) into `src-tauri/tauri.conf.json`:

   ```json
   "plugins": {
     "updater": {
       "pubkey": "<YOUR_PUBLIC_KEY_STRING>",
       "endpoints": [
         "https://github.com/manymore13/houxue/releases/latest/download/latest.json"
       ],
       "windows": {
         "installMode": "passive"
       }
     }
   }
   ```

3. Add two GitHub Repository Secrets in **Settings -> Secrets and variables -> Actions**:
   - `TAURI_SIGNING_PRIVATE_KEY`: Full contents of `~/.tauri/houxue.key`
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: The password you entered when generating the key (leave empty if none)

## 2. How Releases Work

1. Move your changes in `CHANGELOG.md` under a matching version heading:

   ```markdown
   ## [0.2.0] - 2026-12-10
   ```

2. Bump version files and push the tag:

   ```bash
   npm run release -- minor --push
   ```

3. `.github/workflows/release.yml` automatically:
   - Extracts the `## [x.y.z]` section from `CHANGELOG.md` into the GitHub Release body and `latest.json` (`notes`).
   - Enables `createUpdaterArtifacts: true` via `src-tauri/tauri.updater.ci.json` **only when `TAURI_SIGNING_PRIVATE_KEY` is configured** (so open-source contributors can build locally or in forks without a private key).
   - Signs updater bundles (`.sig`) and uploads `latest.json` to the Draft Release.
   - Packages `houxue_<ver>_x64-portable.zip` for Windows portable users.

4. Review and click **Publish release** on GitHub. Once published, `/releases/latest/download/latest.json` serves the new version to all installed clients.

## 3. Mirror / Proxy Prefix Security

Users in regions with slow GitHub access can configure an optional mirror prefix (e.g. `https://ghfast.top/`) in **Settings -> Appearance & Behavior -> Software Updates (OTA)**.
Houxue prepends the prefix when fetching `latest.json` and downloading the installer, while **always enforcing Minisign signature verification** against the embedded public key so an untrusted mirror cannot tamper with binaries.
