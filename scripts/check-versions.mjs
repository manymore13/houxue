#!/usr/bin/env node
/**
 * Fails when the version numbers across the repository disagree.
 *
 * The app version lives in six places; `scripts/release.mjs` is the only
 * supported writer, but a hand edit (or a half-finished merge) desynchronises
 * them silently. CI runs this so the drift is caught before a tag is cut.
 *
 * `package.json` is the source of truth: `vite.config.ts` injects it into the
 * UI via `__APP_VERSION__`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const checks = [];

function readText(relPath) {
  return fs.readFileSync(path.join(root, relPath), "utf8");
}

function readJson(relPath) {
  try {
    return JSON.parse(readText(relPath));
  } catch (err) {
    checks.push({ file: relPath, found: null, error: `invalid JSON: ${err.message}` });
    return null;
  }
}

const pkg = readJson("package.json");
const expected = pkg?.version ?? null;
if (!expected) {
  checks.push({ file: "package.json", found: null, error: "missing \"version\"" });
}

function expect(relPath, label, found) {
  checks.push({ file: `${relPath}${label ? ` (${label})` : ""}`, found });
}

const tauriConf = readJson("src-tauri/tauri.conf.json");
if (tauriConf) expect("src-tauri/tauri.conf.json", "", tauriConf.version);

const lock = readJson("package-lock.json");
if (lock) {
  expect("package-lock.json", "root", lock.version);
  expect("package-lock.json", "packages[\"\"]", lock.packages?.[""]?.version);
}

const cargoToml = readText("src-tauri/Cargo.toml");
const cargoTomlVersion = /\[package\][\s\S]*?\r?\nversion\s*=\s*"([^"]+)"/.exec(cargoToml)?.[1];
expect("src-tauri/Cargo.toml", "[package]", cargoTomlVersion);

const cargoLock = readText("src-tauri/Cargo.lock");
const cargoLockVersion =
  /\[\[package\]\]\r?\nname\s*=\s*"houxue"\r?\nversion\s*=\s*"([^"]+)"/.exec(cargoLock)?.[1];
expect("src-tauri/Cargo.lock", "package houxue", cargoLockVersion);

const mismatches = checks.filter((entry) => entry.error || entry.found !== expected);

if (mismatches.length > 0) {
  console.error(`check-versions: package.json says ${expected}, but:`);
  for (const entry of mismatches) {
    const detail = entry.error ? entry.error : `"${entry.found}"`;
    console.error(`  ${entry.file}: ${detail}`);
  }
  console.error("");
  console.error("Run `npm run release -- <version> --no-git` (or the full release flow) to sync them.");
  process.exit(1);
}

// A CHANGELOG section is what the release workflow uses for release notes; its
// absence is a warning rather than a failure because the files are bumped in a
// separate commit from the notes.
const changelog = readText("CHANGELOG.md");
const hasSection = changelog.includes(`## [${expected}]`);
console.log(
  `check-versions: all files agree on ${expected}` +
    (hasSection ? "" : ` (warning: CHANGELOG.md has no "## [${expected}]" section)`)
);
