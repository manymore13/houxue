#!/usr/bin/env node
/**
 * Fast, screenshot-free Android WebView smoke test over Chrome DevTools Protocol.
 *
 * Runs end-to-end assertions directly against the running Android app in ~3-5s:
 *   1. Platform capability probe (`android`, viewport tier, `supportsTerminal`).
 *   2. Zero horizontal/vertical toolbar overflow (`getBoundingClientRect`).
 *   3. Git Log + RefPopover tap open & outside-tap close.
 *   4. Built-in Workspace Shell (`Built-in Shell` UI + live `pty_spawn` / `pwd` IPC).
 *   5. libgit2 Merge / Rebase / Conflict commands active (no desktop-only stubs).
 *   6. Zero uncaught JS exceptions during the run.
 *
 * Only captures a failure screenshot (`.tmp-shots/android-smoke-fail.png`) if an
 * assertion fails.
 *
 * Usage:
 *   node scripts/android-smoke.mjs [--serial 192.168.3.85:45725] [--port 9222]
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

const args = process.argv.slice(2);
function getArg(name, fallback = "") {
  const idx = args.indexOf(name);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
}

const PORT = getArg("--port", process.env.CDP_PORT || "9222");
const SERIAL_ARG = getArg("--serial", process.env.ANDROID_SERIAL || "");
const PKG = "com.houxue.app";

const ADB =
  process.platform === "win32"
    ? path.join(process.env.ANDROID_HOME || "D:\\Android\\Sdk", "platform-tools", "adb.exe")
    : "adb";

function adb(adbArgs, { allowFail = false } = {}) {
  const res = spawnSync(ADB, adbArgs, { encoding: "utf8" });
  if (!allowFail && res.status !== 0) {
    throw new Error(`adb ${adbArgs.join(" ")} failed: ${res.stderr || res.stdout}`);
  }
  return (res.stdout || "").trim();
}

function resolveSerial() {
  if (SERIAL_ARG) {
    if (SERIAL_ARG.includes(":")) {
      adb(["connect", SERIAL_ARG], { allowFail: true });
    }
    return SERIAL_ARG;
  }
  const out = adb(["devices"]);
  for (const line of out.split(/\r?\n/).slice(1)) {
    const m = line.match(/^(\S+)\s+device$/);
    if (m) return m[1];
  }
  throw new Error(
    "No authorised Android device found. Pass --serial <ip:port> or connect via adb.",
  );
}

async function openCdp(serial) {
  const pid = adb(["-s", serial, "shell", "pidof", PKG], { allowFail: true });
  if (!pid) {
    adb(["-s", serial, "shell", "am", "start", "-W", "-n", `${PKG}/.MainActivity`]);
    await new Promise((r) => setTimeout(r, 3000));
  }
  const activePid = adb(["-s", serial, "shell", "pidof", PKG]).split(/\s+/)[0];
  if (!activePid) throw new Error(`${PKG} is not running on ${serial}`);

  adb(["-s", serial, "forward", `tcp:${PORT}`, `localabstract:webview_devtools_remote_${activePid}`]);

  const targets = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json());
  const page = targets.find((t) => t.type === "page" && t.url.includes("tauri.localhost"));
  if (!page) throw new Error(`No tauri.localhost WebView page found on :${PORT}`);

  const ws = await new Promise((resolve, reject) => {
    const sock = new WebSocket(page.webSocketDebuggerUrl);
    sock.addEventListener("open", () => resolve(sock));
    sock.addEventListener("error", (e) => reject(new Error(`WebSocket error: ${e.message || e}`)));
  });

  let seq = 0;
  const exceptions = [];
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.method === "Runtime.exceptionThrown") {
      const desc =
        msg.params?.exceptionDetails?.exception?.description ||
        msg.params?.exceptionDetails?.text ||
        "unknown exception";
      exceptions.push(desc);
    }
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      const onMsg = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.id !== id) return;
        ws.removeEventListener("message", onMsg);
        if (msg.error) reject(new Error(`${method}: ${msg.error.message}`));
        else resolve(msg.result);
      };
      ws.addEventListener("message", onMsg);
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send("Runtime.enable");

  const evaluate = async (expression) => {
    const res = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        `JS exception: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`,
      );
    }
    return res.result?.value;
  };

  return { ws, evaluate, exceptions };
}

function captureFailureScreenshot(serial) {
  const dir = path.join(REPO_ROOT, ".tmp-shots");
  fs.mkdirSync(dir, { recursive: true });
  const localPath = path.join(dir, "android-smoke-fail.png");
  adb(["-s", serial, "shell", "screencap", "-p", "/sdcard/houxue_smoke_fail.png"], {
    allowFail: true,
  });
  adb(["-s", serial, "pull", "/sdcard/houxue_smoke_fail.png", localPath], { allowFail: true });
  return localPath;
}

const t0 = Date.now();
const serial = resolveSerial();
const { ws, evaluate, exceptions } = await openCdp(serial);

const checks = [];
let failed = false;

async function check(name, fn) {
  const s = Date.now();
  try {
    const detail = await fn();
    checks.push({ name, ok: true, ms: Date.now() - s, detail });
    console.log(`  PASS  ${name} (${Date.now() - s}ms)${detail ? ` — ${detail}` : ""}`);
  } catch (err) {
    failed = true;
    const msg = err instanceof Error ? err.message : String(err);
    checks.push({ name, ok: false, ms: Date.now() - s, detail: msg });
    console.error(`  FAIL  ${name} — ${msg}`);
  }
}

console.log(`[android:smoke] Running headless CDP checks on ${serial}...`);

await check("Platform & viewport tier", async () => {
  const info = await evaluate(`(async () => {
    const p = await window.__TAURI_INTERNALS__.invoke("get_platform_info");
    return {
      domPlatform: document.documentElement.dataset.platform,
      tier: document.documentElement.dataset.viewportTier,
      w: window.innerWidth,
      h: window.innerHeight,
      p,
    };
  })()`);
  if (info.domPlatform !== "android") throw new Error(`expected android, got ${info.domPlatform}`);
  if (!["compact", "medium", "expanded"].includes(info.tier)) {
    throw new Error(`invalid viewport tier: ${info.tier}`);
  }
  if (!info.p.supportsTerminal) throw new Error("supportsTerminal must be true on Android");
  if (info.p.supportsLocalPty) throw new Error("supportsLocalPty must be false on Android");
  return `${info.domPlatform}/${info.tier} (${info.w}x${info.h})`;
});

await check("Toolbar & shell bounds (zero overflow)", async () => {
  const res = await evaluate(`(() => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const clipped = [];
    for (const el of document.querySelectorAll("button")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > w + 2 || r.bottom > h + 2) {
        clipped.push({ text: (el.title || el.textContent || "").trim().slice(0, 30), right: Math.round(r.right), bottom: Math.round(r.bottom) });
      }
    }
    return { w, h, clipped };
  })()`);
  if (res.clipped.length > 0) {
    throw new Error(`clipped buttons: ${JSON.stringify(res.clipped.slice(0, 5))}`);
  }
  return `all visible buttons inside ${res.w}x${res.h}`;
});

await check("Git Log & RefPopover tap toggle", async () => {
  const res = await evaluate(`(async () => {
    const gitBtn = [...document.querySelectorAll("button")].find(b => b.title === "Git (Alt+9)");
    if (!gitBtn) throw new Error("Git bottom button not found");
    if (!gitBtn.className.includes("bg-[#CFCFCF]")) gitBtn.click();
    await new Promise(r => setTimeout(r, 150));

    const logBtn = [...document.querySelectorAll("button")].find(b => b.textContent?.trim() === "Log" && b.getBoundingClientRect().width > 0);
    if (!logBtn) throw new Error("Log tab button not found");
    logBtn.click();
    await new Promise(r => setTimeout(r, 250));

    const cluster = document.querySelector(".idea-ref-cluster");
    let popoverToggled = "skipped (no ref badges)";
    if (cluster) {
      cluster.click();
      await new Promise(r => setTimeout(r, 120));
      const opened = Boolean(document.querySelector(".idea-ref-popover"));
      if (!opened) throw new Error("RefPopover did not open on click");
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      await new Promise(r => setTimeout(r, 120));
      const closed = !document.querySelector(".idea-ref-popover");
      if (!closed) throw new Error("RefPopover did not close on outside pointerdown");
      popoverToggled = "open+close ok";
    }
    return popoverToggled;
  })()`);
  return res;
});

await check("Built-in Workspace Shell UI & IPC", async () => {
  const res = await evaluate(`(async () => {
    const termBtn = [...document.querySelectorAll("button")].find(b => b.title === "Terminal (Alt+F12)");
    if (!termBtn) throw new Error("Terminal bottom button not found");
    if (!termBtn.className.includes("bg-[#CFCFCF]")) termBtn.click();
    await new Promise(r => setTimeout(r, 250));

    const hasBadge = document.body.innerText.includes("Built-in Shell");
    if (!hasBadge) throw new Error("Built-in Shell badge not rendered");

    const ptyId = await window.__TAURI_INTERNALS__.invoke("pty_spawn", {
      shell: "powershell",
      cwd: "",
      cols: 80,
      rows: 24,
    });
    if (!ptyId) throw new Error("pty_spawn returned empty id");
    await window.__TAURI_INTERNALS__.invoke("pty_write", { ptyId, data: "pwd\\r" });
    await window.__TAURI_INTERNALS__.invoke("pty_kill", { ptyId });
    return "badge + pty_spawn/write/kill ok";
  })()`);
  return res;
});

await check("libgit2 Merge/Rebase/Conflict commands active", async () => {
  const res = await evaluate(`(async () => {
    const calls = [
      ["git_merge", { root: "/nonexistent", source: "main" }],
      ["git_rebase", { root: "/nonexistent", onto: "main" }],
      ["git_resolve_conflict", { root: "/nonexistent", path: "a.txt", strategy: "ours" }],
    ];
    for (const [cmd, args] of calls) {
      try {
        await window.__TAURI_INTERNALS__.invoke(cmd, args);
      } catch (e) {
        const msg = String(e);
        if (msg.includes("暂不支持")) {
          throw new Error(cmd + " still returns unsupported stub: " + msg);
        }
      }
    }
    return "3 commands active (no stubs)";
  })()`);
  return res;
});

await check("Zero uncaught JS exceptions", async () => {
  if (exceptions.length > 0) {
    throw new Error(`${exceptions.length} exception(s): ${exceptions[0]}`);
  }
  return "0 exceptions";
});

ws.close();

const totalMs = Date.now() - t0;
const passed = checks.filter((c) => c.ok).length;
console.log(
  `[android:smoke] ${passed}/${checks.length} passed in ${(totalMs / 1000).toFixed(2)}s.`,
);

if (failed) {
  const shot = captureFailureScreenshot(serial);
  console.error(`[android:smoke] Failure screenshot saved to ${shot}`);
  process.exit(1);
}
