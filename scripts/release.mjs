import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;
const BUMP_TYPES = new Set(["patch", "minor", "major"]);

function printUsage() {
  console.log(`Usage:
  npm run release -- <patch|minor|major|x.y.z> [options]

Options:
  --push         Push current branch and new tag to origin after committing
  --no-git       Update version files only (skip git commit & tag)
  --allow-dirty  Allow running with uncommitted changes in the working tree
  --dry-run      Preview target version and files without modifying anything
  -h, --help     Show this help message

Examples:
  npm run release -- patch
  npm run release -- minor --push
  npm run release -- 0.2.0 --dry-run`);
}

function parseArgs(argv) {
  let target = null;
  const flags = {
    push: false,
    noGit: false,
    allowDirty: false,
    dryRun: false,
    help: false,
  };

  for (const arg of argv) {
    if (arg === "-h" || arg === "--help") {
      flags.help = true;
    } else if (arg === "--push") {
      flags.push = true;
    } else if (arg === "--no-git") {
      flags.noGit = true;
    } else if (arg === "--allow-dirty") {
      flags.allowDirty = true;
    } else if (arg === "--dry-run") {
      flags.dryRun = true;
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (!target) {
      target = arg;
    } else {
      throw new Error(`Unexpected extra argument: ${arg}`);
    }
  }

  return { target, flags };
}

function resolveNextVersion(currentVersion, target) {
  if (BUMP_TYPES.has(target)) {
    const match = SEMVER_RE.exec(currentVersion);
    if (!match) {
      throw new Error(`Current version "${currentVersion}" is not valid semver`);
    }
    let major = Number(match[1]);
    let minor = Number(match[2]);
    let patch = Number(match[3]);
    if (target === "major") {
      major += 1;
      minor = 0;
      patch = 0;
    } else if (target === "minor") {
      minor += 1;
      patch = 0;
    } else {
      patch += 1;
    }
    return `${major}.${minor}.${patch}`;
  }

  const normalized = target.startsWith("v") ? target.slice(1) : target;
  if (!SEMVER_RE.test(normalized)) {
    throw new Error(
      `Invalid version "${target}". Expected patch, minor, major, or semver like 0.2.0`
    );
  }
  return normalized;
}

function replaceOnce(content, pattern, replacer, label) {
  if (typeof replacer !== "function") {
    throw new TypeError(`replacer for ${label} must be a function`);
  }
  let count = 0;
  const next = content.replace(pattern, (...args) => {
    count += 1;
    if (count > 1) return args[0];
    return replacer(...args);
  });
  if (count !== 1) {
    throw new Error(`Expected exactly 1 match for ${label}, found ${count}`);
  }
  return next;
}

function updateJsonVersion(filePath, nextVersion, dryRun) {
  const raw = fs.readFileSync(filePath, "utf8");
  const parsed = JSON.parse(raw);
  if (parsed.version === nextVersion) {
    return false;
  }
  const updated = replaceOnce(
    raw,
    /^(\s*"version":\s*)"[^"]+"/m,
    (_match, prefix) => `${prefix}"${nextVersion}"`,
    `${filePath} version`
  );
  const validated = JSON.parse(updated);
  if (validated.version !== nextVersion) {
    throw new Error(`Failed to verify updated version in ${filePath}`);
  }
  if (!dryRun) {
    fs.writeFileSync(filePath, updated, "utf8");
  }
  return true;
}

function updatePackageLockVersion(filePath, nextVersion, dryRun) {
  if (!fs.existsSync(filePath)) return false;
  const raw = fs.readFileSync(filePath, "utf8");
  const updated = raw
    .replace(
      /^(\s{2}"version":\s*)"[^"]+"/m,
      (_match, prefix) => `${prefix}"${nextVersion}"`
    )
    .replace(
      /("packages":\s*\{\s*\r?\n\s*""\s*:\s*\{[\s\S]*?\r?\n\s*"version":\s*)"[^"]+"/,
      (_match, prefix) => `${prefix}"${nextVersion}"`
    );
  if (updated === raw) {
    return false;
  }
  JSON.parse(updated);
  if (!dryRun) {
    fs.writeFileSync(filePath, updated, "utf8");
  }
  return true;
}

function updateCargoTomlVersion(filePath, nextVersion, dryRun) {
  const raw = fs.readFileSync(filePath, "utf8");
  const updated = replaceOnce(
    raw,
    /(\[package\][\s\S]*?\r?\nversion\s*=\s*)"[^"]+"/,
    (_match, prefix) => `${prefix}"${nextVersion}"`,
    `${filePath} [package] version`
  );
  if (updated === raw) return false;
  if (!dryRun) {
    fs.writeFileSync(filePath, updated, "utf8");
  }
  return true;
}

function updateCargoLockVersion(filePath, packageName, nextVersion, dryRun) {
  if (!fs.existsSync(filePath)) return false;
  const raw = fs.readFileSync(filePath, "utf8");
  const pattern = new RegExp(
    `(\\[\\[package\\]\\]\\r?\\nname\\s*=\\s*"${packageName}"\\r?\\nversion\\s*=\\s*)"[^"]+"`
  );
  const updated = replaceOnce(
    raw,
    pattern,
    (_match, prefix) => `${prefix}"${nextVersion}"`,
    `${filePath} package ${packageName} version`
  );
  if (updated === raw) return false;
  if (!dryRun) {
    fs.writeFileSync(filePath, updated, "utf8");
  }
  return true;
}

function git(args, options = {}) {
  return execFileSync("git", args, {
    encoding: "utf8",
    stdio: options.inherit ? "inherit" : "pipe",
  });
}

function main() {
  const { target, flags } = parseArgs(process.argv.slice(2));
  if (flags.help || !target) {
    printUsage();
    process.exit(flags.help ? 0 : 1);
  }

  const root = process.cwd();
  const pkgPath = path.join(root, "package.json");
  const pkgLockPath = path.join(root, "package-lock.json");
  const tauriConfPath = path.join(root, "src-tauri/tauri.conf.json");
  const cargoTomlPath = path.join(root, "src-tauri/Cargo.toml");
  const cargoLockPath = path.join(root, "src-tauri/Cargo.lock");

  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const currentVersion = pkg.version;
  const nextVersion = resolveNextVersion(currentVersion, target);
  const tagName = `v${nextVersion}`;

  if (nextVersion === currentVersion && !flags.noGit) {
    throw new Error(`Target version ${nextVersion} is already the current version`);
  }

  if (!flags.noGit) {
    if (!flags.allowDirty) {
      const status = git(["status", "--porcelain"]).trim();
      if (status) {
        throw new Error(
          "Working tree has uncommitted changes. Commit/stash them first, or pass --allow-dirty."
        );
      }
    }

    const existingTag = git(["tag", "--list", tagName]).trim();
    if (existingTag === tagName) {
      throw new Error(`Git tag "${tagName}" already exists`);
    }
  }

  const touched = [];
  if (updateJsonVersion(pkgPath, nextVersion, flags.dryRun)) {
    touched.push("package.json");
  }
  if (updatePackageLockVersion(pkgLockPath, nextVersion, flags.dryRun)) {
    touched.push("package-lock.json");
  }
  if (updateJsonVersion(tauriConfPath, nextVersion, flags.dryRun)) {
    touched.push("src-tauri/tauri.conf.json");
  }
  if (updateCargoTomlVersion(cargoTomlPath, nextVersion, flags.dryRun)) {
    touched.push("src-tauri/Cargo.toml");
  }
  if (updateCargoLockVersion(cargoLockPath, "houxue", nextVersion, flags.dryRun)) {
    touched.push("src-tauri/Cargo.lock");
  }

  if (flags.dryRun) {
    console.log(`[dry-run] ${currentVersion} -> ${nextVersion} (tag: ${tagName})`);
    console.log(
      touched.length > 0
        ? `[dry-run] Would update: ${touched.join(", ")}`
        : `[dry-run] All version files already at ${nextVersion}.`
    );
    if (!flags.noGit) {
      console.log(`[dry-run] Would commit: chore(release): bump version to ${nextVersion}`);
      console.log(`[dry-run] Would create tag: ${tagName}`);
      if (flags.push) {
        console.log(`[dry-run] Would run: git push origin HEAD ${tagName}`);
      }
    }
    return;
  }

  console.log(`Updated version: ${currentVersion} -> ${nextVersion}`);
  console.log(
    touched.length > 0
      ? `Modified files: ${touched.join(", ")}`
      : `All version files already at ${nextVersion}.`
  );

  if (flags.noGit) {
    return;
  }

  git(["add", "--", ...touched], { inherit: true });
  git(["commit", "-m", `chore(release): bump version to ${nextVersion}`], {
    inherit: true,
  });
  git(["tag", tagName], { inherit: true });

  console.log(`Created commit and tag ${tagName}.`);

  if (flags.push) {
    git(["push", "origin", "HEAD", tagName], { inherit: true });
    console.log(
      `Pushed branch and ${tagName}. GitHub Actions will build Draft Release "${tagName}".`
    );
  } else {
    console.log("");
    console.log("Next step:");
    console.log(`  git push origin HEAD ${tagName}`);
    console.log("Then review and publish the Draft Release in GitHub Releases.");
  }
}

try {
  main();
} catch (err) {
  console.error(`release error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
