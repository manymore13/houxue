import fs from "node:fs";
import path from "node:path";

const TARGET_SPECS = {
  "windows-x64": [
    {
      dir: "src-tauri/target/release/bundle/nsis",
      match: (name) => name.endsWith("-setup.exe"),
      assetName: (version) => `Houxue-${version}-windows-x64-setup.exe`,
    },
  ],
  "macos-universal": [
    {
      dir: "src-tauri/target/universal-apple-darwin/release/bundle/dmg",
      match: (name) => name.endsWith(".dmg"),
      assetName: (version) => `Houxue-${version}-macos-universal.dmg`,
    },
  ],
  "linux-x64": [
    {
      dir: "src-tauri/target/release/bundle/appimage",
      match: (name) => name.endsWith(".AppImage"),
      assetName: (version) => `Houxue-${version}-linux-x64.AppImage`,
    },
    {
      dir: "src-tauri/target/release/bundle/deb",
      match: (name) => name.endsWith(".deb"),
      assetName: (version) => `Houxue-${version}-linux-x64.deb`,
    },
  ],
  "android-arm64": [
    {
      dir: "src-tauri/gen/android/app/build/outputs/apk/arm64/release",
      match: (name) => name.endsWith(".apk"),
      assetName: (version) => `Houxue-${version}-android-arm64.apk`,
    },
  ],
};

function parseArgs(argv) {
  const args = { target: "", version: "", dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--target") {
      args.target = argv[++i] || "";
    } else if (arg === "--version") {
      args.version = argv[++i] || "";
    } else if (arg === "--dry-run") {
      args.dryRun = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!args.target || !(args.target in TARGET_SPECS)) {
    throw new Error(
      `Invalid --target "${args.target}". Expected one of: ${Object.keys(TARGET_SPECS).join(", ")}`
    );
  }
  const normalizedVersion = args.version.replace(/^v/, "").trim();
  if (!normalizedVersion) {
    throw new Error("Missing required --version <x.y.z>");
  }
  args.version = normalizedVersion;
  return args;
}

function findSingleArtifact(bundleDir, matcher) {
  const absDir = path.resolve(bundleDir);
  if (!fs.existsSync(absDir)) {
    throw new Error(`Bundle directory not found: ${absDir}`);
  }
  const entries = fs
    .readdirSync(absDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && matcher(entry.name))
    .map((entry) => path.join(absDir, entry.name));
  if (entries.length === 0) {
    throw new Error(`No matching artifact found in ${absDir}`);
  }
  if (entries.length > 1) {
    throw new Error(`Expected 1 artifact in ${absDir}, found ${entries.length}: ${entries.join(", ")}`);
  }
  return entries[0];
}

async function githubRequest(url, token, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GitHub API ${options.method || "GET"} ${url} failed (${res.status}): ${body}`);
  }
  if (res.status === 204) return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

async function main() {
  const { target, version, dryRun } = parseArgs(process.argv.slice(2));
  const specs = TARGET_SPECS[target];
  const artifacts = specs.map((spec) => {
    const sourcePath = dryRun ? path.resolve(spec.dir) : findSingleArtifact(spec.dir, spec.match);
    return {
      sourcePath,
      assetName: spec.assetName(version),
    };
  });

  if (dryRun) {
    for (const item of artifacts) {
      console.log(`[dry-run] ${target}: ${item.sourcePath} -> ${item.assetName}`);
    }
    return;
  }

  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if (!token || !repo) {
    throw new Error("GITHUB_TOKEN and GITHUB_REPOSITORY environment variables are required");
  }

  const tagName = `v${version}`;
  const releases = await githubRequest(
    `https://api.github.com/repos/${repo}/releases?per_page=30`,
    token
  );
  const release = Array.isArray(releases)
    ? releases.find((item) => item.tag_name === tagName)
    : null;
  if (!release) {
    throw new Error(`Release for tag "${tagName}" was not found`);
  }

  const uploadBase = release.upload_url.replace(/\{\?name,label\}$/, "");
  const existingAssets = Array.isArray(release.assets) ? release.assets : [];

  for (const { sourcePath, assetName } of artifacts) {
    const existing = existingAssets.find((asset) => asset.name === assetName);
    if (existing) {
      console.log(`Deleting existing asset ${assetName} (id=${existing.id}) before re-upload...`);
      await githubRequest(
        `https://api.github.com/repos/${repo}/releases/assets/${existing.id}`,
        token,
        { method: "DELETE" }
      );
    }

    const bytes = fs.readFileSync(sourcePath);
    const uploadUrl = `${uploadBase}?name=${encodeURIComponent(assetName)}`;
    console.log(`Uploading ${path.basename(sourcePath)} as ${assetName} (${bytes.length} bytes)...`);
    await githubRequest(uploadUrl, token, {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(bytes.length),
      },
      body: bytes,
    });
  }

  console.log(`Uploaded ${artifacts.length} asset(s) for ${target} to ${tagName}.`);
}

main().catch((err) => {
  console.error(`upload-release-assets error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
