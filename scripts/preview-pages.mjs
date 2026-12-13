#!/usr/bin/env node
/**
 * Local static preview server that mounts `dist-pages/` under `PAGES_BASE`
 * (default `/houxue/`) so relative paths and `/demo/` routing match GitHub Pages.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distPagesDir = path.join(rootDir, "dist-pages");

function normalizeBase(raw) {
  let base = (raw || "/houxue/").trim();
  if (!base.startsWith("/")) base = `/${base}`;
  if (!base.endsWith("/")) base = `${base}/`;
  return base;
}

const base = normalizeBase(process.env.PAGES_BASE);
const port = Number(process.env.PORT || 4173);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".gif": "image/gif",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".ico": "image/x-icon",
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];

  if (urlPath === "/" && base !== "/") {
    res.writeHead(302, { Location: base });
    res.end();
    return;
  }

  const baseWithoutTrailing = base.slice(0, -1);
  if (base !== "/" && urlPath === baseWithoutTrailing) {
    res.writeHead(302, { Location: base });
    res.end();
    return;
  }

  if (!urlPath.startsWith(base)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(`Not Found (expected mount under ${base})`);
    return;
  }

  const rel = decodeURIComponent(urlPath.slice(base.length));
  const safeRel = path.normalize(rel).replace(/^(\.\.(\/|\\|$))+/, "");
  let targetPath = path.join(distPagesDir, safeRel);

  if (fs.existsSync(targetPath) && fs.statSync(targetPath).isDirectory()) {
    if (!urlPath.endsWith("/")) {
      res.writeHead(301, { Location: `${urlPath}/` });
      res.end();
      return;
    }
    targetPath = path.join(targetPath, "index.html");
  }

  if (!fs.existsSync(targetPath) || !fs.statSync(targetPath).isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(`404 Not Found: ${urlPath}`);
    return;
  }

  const ext = path.extname(targetPath).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "Cache-Control": "no-cache",
  });
  fs.createReadStream(targetPath).pipe(res);
});

server.listen(port, "127.0.0.1", () => {
  console.log(`[preview-pages] Serving ${distPagesDir} at http://localhost:${port}${base}`);
});
