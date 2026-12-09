import fs from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const host = process.env.TAURI_DEV_HOST;
const pkg = JSON.parse(fs.readFileSync(new URL("./package.json", import.meta.url), "utf8"));

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  build: {
    // Chrome 74 is the floor for the Android system WebView shipped on API 29
    // emulators/tablets; desktop WebView2 is far newer, so the only cost is a
    // slightly larger bundle from optional-chaining/nullish-coalescing lowering.
    target: ["es2019", "chrome74", "safari13"],
    // Vite empties `dist` by default, which deletes 100+ files in one call and
    // trips the host sandbox's bulk-delete guard during `tauri android build`.
    // Cleanup is handled explicitly by `npm run clean:dist` instead.
    emptyOutDir: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("katex") || id.includes("mermaid")) return undefined;
          if (
            id.includes("node_modules/react/") ||
            id.includes("node_modules/react-dom/") ||
            id.includes("node_modules/scheduler/") ||
            id.includes("node_modules/zustand/")
          ) {
            return "react-vendor";
          }
          if (
            id.includes("@codemirror/lang-") ||
            (id.includes("@lezer/") &&
              !id.includes("@lezer/common") &&
              !id.includes("@lezer/highlight") &&
              !id.includes("@lezer/lr"))
          ) {
            return "codemirror-langs";
          }
          if (
            id.includes("@codemirror/") ||
            id.includes("@lezer/") ||
            id.includes("node_modules/codemirror/")
          ) {
            return "codemirror";
          }
          if (id.includes("markdown-it") || id.includes("highlight.js")) {
            return "markdown";
          }
          if (id.includes("@xterm/")) {
            return "xterm";
          }
          return undefined;
        },
      },
    },
  },
});
