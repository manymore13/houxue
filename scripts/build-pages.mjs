#!/usr/bin/env node
/**
 * Builds the combined GitHub Pages bundle into `dist-pages/`:
 *   - `/`      <- `site/` flagship landing page
 *   - `/assets`<- copied from `docs/assets/`
 *   - `/demo/` <- main app built with `VITE_WEB_DEMO=true`
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distPagesDir = path.join(rootDir, "dist-pages");
const demoOutDir = path.join(distPagesDir, "demo");
const viteBin = path.join(rootDir, "node_modules", "vite", "bin", "vite.js");

function normalizeBase(raw) {
  let base = (raw || "/houxue/").trim();
  if (!base.startsWith("/")) base = `/${base}`;
  if (!base.endsWith("/")) base = `${base}/`;
  return base;
}

const pagesBase = normalizeBase(process.env.PAGES_BASE);
const demoBase = `${pagesBase}demo/`;

function runVite(args, extraEnv = {}) {
  const result = spawnSync(process.execPath, [viteBin, ...args], {
    cwd: rootDir,
    stdio: "inherit",
    env: {
      ...process.env,
      ...extraEnv,
    },
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

console.log(`[build-pages] Cleaning ${distPagesDir} (PAGES_BASE=${pagesBase})`);
fs.rmSync(distPagesDir, { recursive: true, force: true });
fs.mkdirSync(distPagesDir, { recursive: true });

console.log("[build-pages] Building landing page (site/)...");
runVite(["build", "--config", "site/vite.config.ts"], {
  PAGES_BASE: pagesBase,
});

console.log("[build-pages] Copying docs/assets/ into dist-pages/assets/...");
const assetsSrcDir = path.join(rootDir, "docs", "assets");
const assetsDstDir = path.join(distPagesDir, "assets");
fs.mkdirSync(assetsDstDir, { recursive: true });

const requiredAssets = [
  "houxue-logo.png",
  "screenshot-darcula.png",
  "screenshot-light.png",
  "demo.gif",
];

for (const file of requiredAssets) {
  const src = path.join(assetsSrcDir, file);
  if (!fs.existsSync(src)) {
    console.error(`[build-pages] Missing required asset: ${src}`);
    process.exit(1);
  }
  fs.copyFileSync(src, path.join(assetsDstDir, file));
}

console.log(`[build-pages] Building interactive web demo (${demoBase})...`);
fs.mkdirSync(demoOutDir, { recursive: true });
runVite(["build", "--base", demoBase, "--outDir", "dist-pages/demo"], {
  VITE_WEB_DEMO: "true",
});

fs.writeFileSync(path.join(distPagesDir, ".nojekyll"), "", "utf8");

const mustExist = [
  path.join(distPagesDir, "index.html"),
  path.join(demoOutDir, "index.html"),
  path.join(distPagesDir, ".nojekyll"),
  ...requiredAssets.map((f) => path.join(assetsDstDir, f)),
];

for (const target of mustExist) {
  if (!fs.existsSync(target)) {
    console.error(`[build-pages] Verification failed: missing ${target}`);
    process.exit(1);
  }
}

console.log("[build-pages] Done! Verified landing page, assets, and /demo/ bundle in dist-pages/.");
