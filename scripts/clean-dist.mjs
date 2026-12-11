#!/usr/bin/env node
/**
 * Removes the Vite output directory before a build.
 *
 * `vite build` runs with `emptyOutDir: false` because a bulk delete inside some
 * sandboxed environments is rejected mid-build. That leaves stale hashed chunks
 * in `dist/`, which is how an old bundle can survive a rebuild. Doing the delete
 * as one explicit recursive remove keeps the build deterministic and no longer
 * needs Python.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distDir = path.join(root, "dist");

function directorySize(dir) {
  let total = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        try {
          total += fs.statSync(full).size;
        } catch {
          // Vanished while walking; nothing to count.
        }
      }
    }
  }
  return total;
}

if (!fs.existsSync(distDir)) {
  console.log("clean-dist: dist/ does not exist, nothing to do");
  process.exit(0);
}

const bytes = directorySize(distDir);
try {
  fs.rmSync(distDir, { recursive: true, force: true, maxRetries: 3 });
} catch (err) {
  console.error(`clean-dist: failed to remove ${distDir}: ${err.message}`);
  process.exit(1);
}

const mb = (bytes / (1024 * 1024)).toFixed(1);
console.log(`clean-dist: removed dist/ (${mb} MB)`);
