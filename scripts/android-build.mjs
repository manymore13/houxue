#!/usr/bin/env node
/**
 * Fast, repeatable local Android APK builder with persistent OpenSSL prebuilt caching.
 *
 * - Auto-configures ANDROID_HOME, NDK_HOME, JAVA_HOME, portable CMake, and GNU Make on Windows.
 * - Checks `D:\Android\prebuilt\openssl-<abi>` (override via HOUXUE_OPENSSL_PREBUILT_ROOT).
 *   * Cache HIT : sets OPENSSL_DIR + OPENSSL_STATIC=1 + OPENSSL_NO_VENDOR=1 so openssl-sys
 *                 completely skips openssl-src (cuts rebuilds from ~20 min to ~30-60s).
 *   * Cache MISS: builds normally once, then automatically harvests `openssl-build/install`
 *                 into the persistent cache directory so future builds (even after cargo clean)
 *                 reuse it permanently.
 * - Optional `--run` installs the built APK via adb and launches `com.houxue.app/.MainActivity`.
 *
 * Usage:
 *   node scripts/android-build.mjs [--target aarch64|x86_64|armv7] [--release] [--run]
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const TARGET_DIR = path.join(REPO_ROOT, "src-tauri", "target");
const PREBUILT_ROOT =
  process.env.HOUXUE_OPENSSL_PREBUILT_ROOT ||
  (process.platform === "win32"
    ? "D:\\Android\\prebuilt"
    : path.join(REPO_ROOT, ".cache", "prebuilt"));

const ABI_MAP = {
  aarch64: {
    triple: "aarch64-linux-android",
    envPrefix: "AARCH64_LINUX_ANDROID",
    apkDir: "arm64",
  },
  x86_64: {
    triple: "x86_64-linux-android",
    envPrefix: "X86_64_LINUX_ANDROID",
    apkDir: "x86_64",
  },
  armv7: {
    triple: "armv7-linux-androideabi",
    envPrefix: "ARMV7_LINUX_ANDROIDEABI",
    apkDir: "arm",
  },
};

const args = process.argv.slice(2);
const isRelease = args.includes("--release");
const shouldRun = args.includes("--run");
let abi = "aarch64";
const targetIdx = args.indexOf("--target");
if (targetIdx !== -1 && args[targetIdx + 1]) {
  abi = args[targetIdx + 1];
}

const abiInfo = ABI_MAP[abi];
if (!abiInfo) {
  console.error(`[android:build] Unsupported --target "${abi}". Use: aarch64 | x86_64 | armv7`);
  process.exit(1);
}

function hasValidPrebuiltOpenSsl(dir) {
  return (
    fs.existsSync(path.join(dir, "include", "openssl", "ssl.h")) &&
    fs.existsSync(path.join(dir, "lib", "libssl.a")) &&
    fs.existsSync(path.join(dir, "lib", "libcrypto.a"))
  );
}

function harvestOpenSsl(profile, destDir) {
  const buildDir = path.join(TARGET_DIR, abiInfo.triple, profile, "build");
  if (!fs.existsSync(buildDir)) return false;
  for (const name of fs.readdirSync(buildDir)) {
    if (!name.startsWith("openssl-sys-")) continue;
    const installDir = path.join(buildDir, name, "out", "openssl-build", "install");
    if (hasValidPrebuiltOpenSsl(installDir)) {
      fs.mkdirSync(destDir, { recursive: true });
      fs.cpSync(path.join(installDir, "include"), path.join(destDir, "include"), {
        recursive: true,
        force: true,
      });
      fs.cpSync(path.join(installDir, "lib"), path.join(destDir, "lib"), {
        recursive: true,
        force: true,
      });
      console.log(`[android:build] Cached prebuilt OpenSSL -> ${destDir}`);
      return true;
    }
  }
  return false;
}

const env = { ...process.env };
const home = os.homedir();

if (process.platform === "win32") {
  env.ANDROID_HOME = env.ANDROID_HOME || "D:\\Android\\Sdk";
  env.NDK_HOME = env.NDK_HOME || path.join(env.ANDROID_HOME, "ndk", "26.1.10909125");
  env.JAVA_HOME = env.JAVA_HOME || "C:\\Program Files\\Android\\Android Studio\\jbr";

  const extraPaths = [
    path.join(home, ".workbuddy", "binaries", "make", "bin"),
    path.join(home, ".workbuddy", "binaries", "cmake", "cmake-4.5.1-windows-x86_64", "bin"),
    path.join(env.JAVA_HOME, "bin"),
    "C:\\Program Files\\Git\\usr\\bin",
  ].filter((p) => fs.existsSync(p));

  if (extraPaths.length > 0) {
    env.PATH = `${extraPaths.join(path.delimiter)}${path.delimiter}${env.PATH || ""}`;
  }
}

const prebuiltDir = path.join(PREBUILT_ROOT, `openssl-${abi}`);
const cacheHit = hasValidPrebuiltOpenSsl(prebuiltDir);
if (cacheHit) {
  console.log(`[android:build] Using prebuilt OpenSSL cache: ${prebuiltDir}`);
  env[`${abiInfo.envPrefix}_OPENSSL_DIR`] = prebuiltDir;
  env[`${abiInfo.envPrefix}_OPENSSL_STATIC`] = "1";
  env[`${abiInfo.envPrefix}_OPENSSL_NO_VENDOR`] = "1";
  env.OPENSSL_DIR = prebuiltDir;
  env.OPENSSL_STATIC = "1";
  env.OPENSSL_NO_VENDOR = "1";
} else {
  console.log(
    `[android:build] Prebuilt OpenSSL cache not found at ${prebuiltDir}; building once and caching afterwards.`,
  );
}

const tauriArgs = ["tauri", "android", "build", "--apk", "--target", abi, "--split-per-abi"];
if (!isRelease) {
  tauriArgs.push("--debug");
}

console.log(`[android:build] Running: npx ${tauriArgs.join(" ")}`);
const startMs = Date.now();
const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
const buildRes = spawnSync(npxCmd, tauriArgs, {
  cwd: REPO_ROOT,
  env,
  stdio: "inherit",
  shell: process.platform === "win32",
});

if (buildRes.error) {
  console.error("[android:build] Failed to spawn tauri CLI:", buildRes.error);
  process.exit(1);
}
if (buildRes.status !== 0) {
  process.exit(buildRes.status ?? 1);
}

const elapsedSec = ((Date.now() - startMs) / 1000).toFixed(1);
const profileName = isRelease ? "release" : "debug";
if (!cacheHit) {
  harvestOpenSsl(profileName, prebuiltDir);
}

const apkName = isRelease
  ? `app-${abiInfo.apkDir}-release.apk`
  : `app-${abiInfo.apkDir}-debug.apk`;
const apkPath = path.join(
  REPO_ROOT,
  "src-tauri",
  "gen",
  "android",
  "app",
  "build",
  "outputs",
  "apk",
  abiInfo.apkDir,
  profileName,
  apkName,
);

if (fs.existsSync(apkPath)) {
  const sizeMB = (fs.statSync(apkPath).size / (1024 * 1024)).toFixed(1);
  console.log(`[android:build] Built ${apkPath} (${sizeMB} MB) in ${elapsedSec}s.`);
} else {
  console.log(`[android:build] Build finished in ${elapsedSec}s.`);
}

if (shouldRun) {
  const adb =
    process.platform === "win32"
      ? path.join(env.ANDROID_HOME || "D:\\Android\\Sdk", "platform-tools", "adb.exe")
      : "adb";
  console.log(`[android:build] Installing APK via ${adb}...`);
  const installRes = spawnSync(adb, ["install", "-r", "-t", apkPath], {
    cwd: REPO_ROOT,
    env,
    stdio: "inherit",
  });
  if (installRes.status !== 0) {
    process.exit(installRes.status ?? 1);
  }
  console.log("[android:build] Launching com.houxue.app/.MainActivity...");
  spawnSync(adb, ["shell", "am", "start", "-n", "com.houxue.app/.MainActivity"], {
    cwd: REPO_ROOT,
    env,
    stdio: "inherit",
  });
}
