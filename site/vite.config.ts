import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const siteDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(siteDir, "..");
const docsAssetsDir = path.join(rootDir, "docs", "assets");
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));

function normalizeBase(raw?: string): string {
  let base = (raw || "/houxue/").trim();
  if (!base.startsWith("/")) base = `/${base}`;
  if (!base.endsWith("/")) base = `${base}/`;
  return base;
}

const base = normalizeBase(process.env.PAGES_BASE);

const ASSET_MIME: Record<string, string> = {
  ".png": "image/png",
  ".gif": "image/gif",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

function serveDocsAssets(mountBase: string): Plugin {
  const assetsPrefix = `${mountBase}assets/`;
  return {
    name: "serve-docs-assets",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const reqPath = (req.url || "").split("?")[0];
        if (!reqPath.startsWith(assetsPrefix)) {
          next();
          return;
        }
        const rel = decodeURIComponent(reqPath.slice(assetsPrefix.length));
        if (!rel || rel.includes("..") || rel.includes("/") || rel.includes("\\")) {
          next();
          return;
        }
        const filePath = path.join(docsAssetsDir, rel);
        if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
          next();
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.setHeader("Content-Type", ASSET_MIME[ext] || "application/octet-stream");
        fs.createReadStream(filePath).pipe(res);
      });
    },
  };
}

export default defineConfig({
  root: siteDir,
  base,
  plugins: [serveDocsAssets(base)],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __PAGES_BASE__: JSON.stringify(base),
  },
  server: {
    port: 5174,
    strictPort: true,
  },
  build: {
    outDir: path.resolve(rootDir, "dist-pages"),
    emptyOutDir: false,
    target: "es2020",
  },
});
