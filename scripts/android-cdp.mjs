#!/usr/bin/env node
/**
 * Drive the Android WebView over Chrome DevTools Protocol.
 *
 * The debug build exposes `@webview_devtools_remote_<pid>`; forward it first:
 *   adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>
 *
 * Usage:
 *   node scripts/android-cdp.mjs eval "document.title"
 *   node scripts/android-cdp.mjs click-text "Open Workspace..."   # exact-ish match
 *   node scripts/android-cdp.mjs click-sel ".some-class"
 *   node scripts/android-cdp.mjs text                              # visible text dump
 *   node scripts/android-cdp.mjs state                             # app-level snapshot
 *
 * Every command prints JSON so the caller (or a human) can assert on it.
 */
const PORT = process.env.CDP_PORT || "9222";

async function findTarget() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json`);
  const targets = await res.json();
  const page = targets.find((t) => t.type === "page" && t.url.includes("tauri.localhost"));
  if (!page) throw new Error(`no tauri page on :${PORT} — is the app running and forwarded?`);
  return page.webSocketDebuggerUrl;
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.addEventListener("open", () => resolve(ws));
    ws.addEventListener("error", (e) => reject(new Error(`ws error: ${e.message || e}`)));
  });
}

let seq = 0;
function send(ws, method, params = {}) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const onMessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id !== id) return;
      ws.removeEventListener("message", onMessage);
      if (msg.error) reject(new Error(`${method}: ${msg.error.message}`));
      else resolve(msg.result);
    };
    ws.addEventListener("message", onMessage);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(ws, expression) {
  const res = await send(ws, "Runtime.evaluate", {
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
  return res.result.value;
}

// Click helpers run inside the page so they hit real DOM nodes, not coordinates.
const FIND_BY_TEXT = (text) => `
(() => {
  const wanted = ${JSON.stringify(text)}.trim().toLowerCase();
  const nodes = [...document.querySelectorAll('button, a, [role="menuitem"], [role="tab"], div, span')];
  const exact = nodes.filter((n) => (n.textContent || '').trim().toLowerCase() === wanted);
  const node = exact.find((n) => !n.disabled) || exact[0];
  if (!node) return null;
  node.scrollIntoView({ block: 'center', inline: 'center' });
  const r = node.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, tag: node.tagName };
})()`;

async function dispatchClick(ws, x, y) {
  await send(ws, "Input.dispatchMouseEvent", {
    type: "mousePressed",
    x,
    y,
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  await send(ws, "Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x,
    y,
    button: "left",
    buttons: 0,
    clickCount: 1,
  });
}

const STATE = `
(() => {
  const txt = (s) => (document.querySelector(s)?.textContent || '').trim();
  const status = [...document.querySelectorAll('div, span')]
    .map((n) => (n.textContent || '').trim())
    .filter((t) => /^(Opened workspace|Created workspace|Cloned|Saved|Ready|Reloaded|Project closed)/.test(t));
  return {
    platform: document.documentElement.dataset.platform,
    projectName: txt('[data-testid="project-name"]') || null,
    bodyHasWelcome: document.body.innerText.includes('Select a file from the Project tool window'),
    status: status.slice(-3),
    modals: [...document.querySelectorAll('.fixed.inset-0')].length,
  };
})()`;

const TEXT_DUMP = `
(() => {
  const out = [];
  const walk = (root) => {
    for (const el of root.querySelectorAll('*')) {
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ').trim();
      if (own) out.push(own);
    }
  };
  walk(document.body);
  return [...new Set(out)].join('\\n');
})()`;

const [cmd, arg] = process.argv.slice(2);
if (!cmd) {
  console.error("usage: android-cdp.mjs <eval|click-text|click-sel|click-at|drag|key|text|state> [arg]");
  process.exit(2);
}

try {
  const ws = await connect(await findTarget());
  let result;
  switch (cmd) {
    case "eval":
      result = await evaluate(ws, arg);
      break;
    case "click-text": {
      const hit = await evaluate(ws, FIND_BY_TEXT(arg));
      if (!hit) {
        result = { ok: false, reason: "not found", wanted: arg };
        break;
      }
      await dispatchClick(ws, hit.x, hit.y);
      result = { ok: true, tag: hit.tag, x: Math.round(hit.x), y: Math.round(hit.y) };
      break;
    }
    case "drag": {
      const [x1, y1, x2, y2] = arg.split(",").map(Number);
      await send(ws, "Input.dispatchMouseEvent", {
        type: "mousePressed",
        x: x1,
        y: y1,
        button: "left",
        buttons: 1,
        clickCount: 1,
      });
      const steps = 12;
      for (let i = 1; i <= steps; i += 1) {
        await send(ws, "Input.dispatchMouseEvent", {
          type: "mouseMoved",
          x: x1 + ((x2 - x1) * i) / steps,
          y: y1 + ((y2 - y1) * i) / steps,
          button: "left",
          buttons: 1,
        });
        await new Promise((r) => setTimeout(r, 25));
      }
      await send(ws, "Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x: x2,
        y: y2,
        button: "left",
        buttons: 0,
        clickCount: 1,
      });
      result = { ok: true, from: [x1, y1], to: [x2, y2] };
      break;
    }
    case "click-at": {
      const [x, y] = arg.split(",").map(Number);
      await dispatchClick(ws, x, y);
      result = { ok: true, x, y };
      break;
    }
    case "click-sel":
      result = await evaluate(
        ws,
        `(() => {
          const n = document.querySelector(${JSON.stringify(arg)});
          if (!n) return { ok: false, reason: 'not found' };
          n.click();
          return { ok: true, tag: n.tagName };
        })()`,
      );
      break;
    case "text":
      result = await evaluate(ws, TEXT_DUMP);
      break;
    case "state":
      result = await evaluate(ws, STATE);
      break;
    case "key": {
      // `key <combo>` e.g. "ctrl+v", "ctrl+alt+s", "Escape".
      // Dispatched through CDP so the WebView treats it as a real key event,
      // which is how paste / shortcuts behave on a device with a keyboard.
      const parts = arg.split("+").map((p) => p.trim());
      const keyName = parts.pop();
      const mods = new Set(parts.map((p) => p.toLowerCase()));
      const modifierMask =
        (mods.has("alt") ? 1 : 0) | (mods.has("ctrl") ? 2 : 0) | (mods.has("meta") ? 4 : 0) | (mods.has("shift") ? 8 : 0);
      const text = keyName.length === 1 ? keyName : undefined;
      const vk = keyName.length === 1 ? keyName.toUpperCase().charCodeAt(0) : undefined;
      const base = { key: keyName, modifiers: modifierMask, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
      if (mods.size > 0) {
        await send(ws, "Input.dispatchKeyEvent", { type: "rawKeyDown", ...base });
      }
      if (text) {
        await send(ws, "Input.dispatchKeyEvent", { type: "char", text, ...base });
      }
      await send(ws, "Input.dispatchKeyEvent", { type: "keyUp", ...base });
      result = { ok: true, key: arg };
      break;
    }
    default:
      throw new Error(`unknown command: ${cmd}`);
  }
  console.log(typeof result === "string" ? result : JSON.stringify(result, null, 2));
  ws.close();
} catch (err) {
  console.error(String(err.message || err));
  process.exit(1);
}
