#!/usr/bin/env node
/**
 * Automated showcase capture script for Houxue.
 *
 * Starts the Vite dev server on an isolated port, drives headless Edge via
 * Python Playwright against the English mock workspace, verifies zero console
 * errors, saves fresh Classic Light & Darcula screenshots, and compiles
 * docs/assets/demo.gif using Pillow.
 *
 * Usage:
 *   node scripts/capture-showcase.mjs
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const TMP_DIR = path.join(ROOT, ".tmp-shots");
const PORT = 5179;
const URL = `http://127.0.0.1:${PORT}/`;

fs.mkdirSync(TMP_DIR, { recursive: true });

async function waitForServer(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Dev server did not become ready at ${url} within ${timeoutMs}ms`);
}

const pyScript = `
import os
import sys
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

url = sys.argv[1]
root = Path(sys.argv[2])
tmp_dir = Path(sys.argv[3])
assets_dir = root / "docs" / "assets"
assets_dir.mkdir(parents=True, exist_ok=True)

console_errors = []
page_errors = []

with sync_playwright() as p:
    browser = p.chromium.launch(channel="msedge", headless=True)
    context = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1)
    page = context.new_page()

    page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
    page.on("pageerror", lambda err: page_errors.append(str(err)))

    page.goto(url, wait_until="networkidle")
    page.evaluate("() => localStorage.clear()")
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(1200)

    # Assert dummy menus/buttons are gone
    for forbidden in ["Refactor", "Build", "Run"]:
        assert page.locator("header button", has_text=forbidden).count() == 0, f"Forbidden top menu found: {forbidden}"
    assert page.locator('button[title="Build Project (Ctrl+F9)"]').count() == 0

    # Frame 1: Classic Light — AGENTS.md Preview + Local Changes (select src/router.ts)
    preview_btn = page.locator('button[title="Preview only"]')
    if preview_btn.count() > 0:
        preview_btn.first.click()
    router_row = page.locator("text=router.ts").last
    if router_row.count() > 0:
        router_row.click()
    page.wait_for_timeout(600)
    light_path = assets_dir / "screenshot-light.png"
    page.screenshot(path=str(light_path))
    frame1 = tmp_dir / "01-light-diff.png"
    page.screenshot(path=str(frame1))

    # Frame 2: Side-by-side Diff view
    diff_mode_btn = page.locator('button[title="Switch Diff Viewer Mode"]')
    if diff_mode_btn.count() > 0:
        diff_mode_btn.click()
        page.wait_for_timeout(500)
    frame2 = tmp_dir / "02-side-by-side.png"
    page.screenshot(path=str(frame2))

    # Frame 3: Image Diff Slider (banner-preview.png)
    img_row = page.locator("text=banner-preview.png").last
    if img_row.count() > 0:
        img_row.click()
        page.wait_for_timeout(400)
    slider_btn = page.locator("button", has_text="Slider")
    if slider_btn.count() > 0:
        slider_btn.first.click()
        page.wait_for_timeout(500)
    frame3 = tmp_dir / "03-image-diff.png"
    page.screenshot(path=str(frame3))

    # Frame 4: Git Log DAG
    log_tab = page.locator("button", has_text="Log").first
    if log_tab.count() > 0:
        log_tab.click()
        page.wait_for_timeout(700)
    frame4 = tmp_dir / "04-git-log.png"
    page.screenshot(path=str(frame4))

    # Switch theme to Darcula via Settings modal
    page.locator("header button", has_text="File").first.click()
    page.wait_for_timeout(200)
    page.locator("button", has_text="Settings...").first.click()
    page.wait_for_timeout(300)
    page.locator("button", has_text="Darcula").first.click()
    page.wait_for_timeout(200)
    page.locator("button", has_text="OK").last.click()
    page.wait_for_timeout(500)

    # Open docs/architecture.md tab in Split mode (Mermaid + KaTeX + Rust)
    arch_tab = page.locator("text=architecture.md").first
    if arch_tab.count() > 0:
        arch_tab.click()
        page.wait_for_timeout(300)
    split_btn = page.locator('button[title="Editor and Preview"]')
    if split_btn.count() > 0:
        split_btn.first.click()
    page.wait_for_selector(".mermaid-block svg", timeout=8000)
    page.wait_for_timeout(400)
    darcula_path = assets_dir / "screenshot-darcula.png"
    page.screenshot(path=str(darcula_path))
    frame5 = tmp_dir / "05-darcula-split.png"
    page.screenshot(path=str(frame5))

    # Frame 6: Integrated Terminal
    term_btn = page.locator('button[title="Toggle Terminal (Alt+F12)"]')
    if term_btn.count() > 0:
        term_btn.first.click()
        page.wait_for_selector(".xterm", state="visible", timeout=5000)
        page.wait_for_timeout(400)
        page.locator(".xterm").first.click()
        page.wait_for_timeout(200)
        page.keyboard.type("git diff --stat")
        page.keyboard.press("Enter")
        page.wait_for_timeout(500)
    frame6 = tmp_dir / "06-terminal.png"
    page.screenshot(path=str(frame6))

    # Frame 7: Quick Open overlay
    page.keyboard.press("Control+p")
    page.wait_for_timeout(300)
    page.keyboard.type("engine")
    page.wait_for_timeout(300)
    frame7 = tmp_dir / "07-quick-open.png"
    page.screenshot(path=str(frame7))

    browser.close()

if console_errors or page_errors:
    print("CONSOLE_ERRORS:", console_errors, file=sys.stderr)
    print("PAGE_ERRORS:", page_errors, file=sys.stderr)
    sys.exit(1)

# Build optimized GIF at 1120x700 so GitHub loads it fast while text stays readable
frame_files = [frame1, frame2, frame3, frame4, frame5, frame6, frame7]
durations = [1600, 1400, 1500, 1600, 1800, 1500, 1400]
frames = []
for f in frame_files:
    im = Image.open(f).convert("RGB").resize((1120, 700), Image.Resampling.LANCZOS)
    frames.append(im.quantize(colors=192, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE))

gif_path = assets_dir / "demo.gif"
frames[0].save(
    gif_path,
    save_all=True,
    append_images=frames[1:],
    duration=durations,
    loop=0,
    optimize=True,
)
print(f"Saved {light_path.name} ({light_path.stat().st_size // 1024} KB)")
print(f"Saved {darcula_path.name} ({darcula_path.stat().st_size // 1024} KB)")
print(f"Saved {gif_path.name} ({gif_path.stat().st_size // 1024} KB)")
`;

const viteBin = path.join(ROOT, "node_modules", "vite", "bin", "vite.js");
const vite = spawn(
  process.execPath,
  [viteBin, "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
  {
    cwd: ROOT,
    stdio: "ignore",
  },
);

const cleanup = () => {
  try {
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(vite.pid), "/t", "/f"], { stdio: "ignore" });
    } else {
      vite.kill("SIGTERM");
    }
  } catch {
    // ignore
  }
};

try {
  await waitForServer(URL);
  const py = spawn("python", ["-", URL, ROOT, TMP_DIR], {
    cwd: ROOT,
    stdio: ["pipe", "inherit", "inherit"],
  });
  py.stdin.write(pyScript);
  py.stdin.end();
  const exitCode = await new Promise((resolve) => py.on("close", resolve));
  if (exitCode !== 0) {
    process.exitCode = exitCode ?? 1;
  }
} finally {
  cleanup();
}
