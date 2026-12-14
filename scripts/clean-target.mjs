#!/usr/bin/env node
/**
 * Reclaim disk space from `src-tauri/target` without sending gigabytes to the
 * Windows Recycle Bin (uses Node's direct `fs.rmSync`).
 *
 * Before removing any Android target directory, automatically harvests any
 * compiled OpenSSL (`openssl-build/install`) into the persistent external cache
 * (`D:\Android\prebuilt\openssl-<abi>` by default) so future builds never
 * re-compile OpenSSL from scratch.
 *
 * Usage:
 *   node scripts/clean-target.mjs [--keep-abi aarch64] [--all-android] [--dry-run]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const TARGET_DIR = path.join(REPO_ROOT, "src-tauri", "target");
const PREBUILT_ROOT =
  process.env.HOUXUE_OPENSSL_PREBUILT_ROOT ||
  (process.platform === "win32"
    ? "D:\\Android\\prebuilt"
    : path.join(REPO_ROOT, ".cache", "prebuilt"));

const ANDROID_ABIS = {
  aarch64: "aarch64-linux-android",
  armv7: "armv7-linux-androideabi",
  x86_64: "x86_64-linux-android",
  i686: "i686-linux-android",
};

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const cleanAllAndroid = args.includes("--all-android");
let keepAbi = "aarch64";
const keepIdx = args.indexOf("--keep-abi");
if (keepIdx !== -1 && args[keepIdx + 1]) {
  keepAbi = args[keepIdx + 1];
}

function dirSizeBytes(dir) {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const cur = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        stack.push(full);
      } else {
        try {
          total += fs.statSync(full).size;
        } catch {
          // ignore transient files
        }
      }
    }
  }
  return total;
}

function fmtMB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function harvestOpenSslIfPresent(abi, triple) {
  const destDir = path.join(PREBUILT_ROOT, `openssl-${abi}`);
  if (
    fs.existsSync(path.join(destDir, "lib", "libssl.a")) &&
    fs.existsSync(path.join(destDir, "lib", "libcrypto.a")) &&
    fs.existsSync(path.join(destDir, "include", "openssl", "ssl.h"))
  ) {
    return;
  }

  for (const profile of ["release", "debug"]) {
    const buildDir = path.join(TARGET_DIR, triple, profile, "build");
    if (!fs.existsSync(buildDir)) continue;
    let entries;
    try {
      entries = fs.readdirSync(buildDir);
    } catch {
      continue;
    }
    for (const name of entries) {
      if (!name.startsWith("openssl-sys-")) continue;
      const installDir = path.join(buildDir, name, "out", "openssl-build", "install");
      const libssl = path.join(installDir, "lib", "libssl.a");
      const libcrypto = path.join(installDir, "lib", "libcrypto.a");
      const sslh = path.join(installDir, "include", "openssl", "ssl.h");
      if (fs.existsSync(libssl) && fs.existsSync(libcrypto) && fs.existsSync(sslh)) {
        if (dryRun) {
          console.log(`[dry-run] Would harvest OpenSSL (${abi}) -> ${destDir}`);
          return;
        }
        fs.mkdirSync(destDir, { recursive: true });
        fs.cpSync(path.join(installDir, "include"), path.join(destDir, "include"), {
          recursive: true,
          force: true,
        });
        fs.cpSync(path.join(installDir, "lib"), path.join(destDir, "lib"), {
          recursive: true,
          force: true,
        });
        console.log(`[clean:target] Harvested prebuilt OpenSSL (${abi}) -> ${destDir}`);
        return;
      }
    }
  }
}

function removePath(targetPath, label) {
  if (!fs.existsSync(targetPath)) return 0;
  const stat = fs.statSync(targetPath);
  const size = stat.isDirectory() ? dirSizeBytes(targetPath) : stat.size;
  if (dryRun) {
    console.log(`[dry-run] Would remove ${label}: ${fmtMB(size)}`);
    return size;
  }
  fs.rmSync(targetPath, { recursive: true, force: true });
  console.log(`[clean:target] Removed ${label}: ${fmtMB(size)}`);
  return size;
}

if (!fs.existsSync(TARGET_DIR)) {
  console.log("[clean:target] src-tauri/target does not exist; nothing to clean.");
  process.exit(0);
}

const beforeBytes = dirSizeBytes(TARGET_DIR);
console.log(`[clean:target] Scanning ${TARGET_DIR} (current total: ${fmtMB(beforeBytes)})`);

let reclaimed = 0;

// 1. Harvest OpenSSL from any Android targets before cleaning unused ABIs.
for (const [abi, triple] of Object.entries(ANDROID_ABIS)) {
  harvestOpenSslIfPresent(abi, triple);
}

// 2. Remove unused Android target triples.
for (const [abi, triple] of Object.entries(ANDROID_ABIS)) {
  if (!cleanAllAndroid && abi === keepAbi) continue;
  reclaimed += removePath(path.join(TARGET_DIR, triple), `target/${triple}`);
}

// 3. Remove local desktop release artifacts (CI produces release installers).
reclaimed += removePath(path.join(TARGET_DIR, "release"), "target/release");

// 4. Remove desktop debug incremental cache, PDB symbols, and legacy staticlib archives.
const debugDir = path.join(TARGET_DIR, "debug");
reclaimed += removePath(path.join(debugDir, "incremental"), "target/debug/incremental");

const debugDeps = path.join(debugDir, "deps");
if (fs.existsSync(debugDeps)) {
  for (const name of fs.readdirSync(debugDeps)) {
    if (
      name.endsWith(".pdb") ||
      (name.startsWith("houxue_lib") && name.endsWith(".lib")) ||
      (name.startsWith("libhouxue_lib") && name.endsWith(".a"))
    ) {
      reclaimed += removePath(path.join(debugDeps, name), `target/debug/deps/${name}`);
    }
  }
}
for (const name of ["houxue_lib.lib", "libhouxue_lib.a", "houxue.pdb"]) {
  reclaimed += removePath(path.join(debugDir, name), `target/debug/${name}`);
}

// 5. Remove Android kept ABI incremental cache.
if (!cleanAllAndroid && ANDROID_ABIS[keepAbi]) {
  const keptTriple = ANDROID_ABIS[keepAbi];
  reclaimed += removePath(
    path.join(TARGET_DIR, keptTriple, "debug", "incremental"),
    `target/${keptTriple}/debug/incremental`,
  );
}

const afterBytes = dryRun ? beforeBytes - reclaimed : dirSizeBytes(TARGET_DIR);
console.log(
  `[clean:target] Done. Reclaimed ${fmtMB(reclaimed)} (${fmtMB(beforeBytes)} -> ${fmtMB(afterBytes)}).`,
);
