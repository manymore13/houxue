import MarkdownIt from "markdown-it";
import hljs from "highlight.js/lib/core";
import langMarkdown from "highlight.js/lib/languages/markdown";
import langJs from "highlight.js/lib/languages/javascript";
import langTs from "highlight.js/lib/languages/typescript";
import langJson from "highlight.js/lib/languages/json";
import langYaml from "highlight.js/lib/languages/yaml";
import langBash from "highlight.js/lib/languages/bash";
import langPowershell from "highlight.js/lib/languages/powershell";
import langRust from "highlight.js/lib/languages/rust";
import langPython from "highlight.js/lib/languages/python";
import langSql from "highlight.js/lib/languages/sql";
import langCss from "highlight.js/lib/languages/css";
import langXml from "highlight.js/lib/languages/xml";
import { backend } from "../services/backend";
import { classifyMarkdownHref, createHeadingSlugger } from "./markdownLinks";

hljs.registerLanguage("markdown", langMarkdown);
hljs.registerLanguage("md", langMarkdown);
hljs.registerLanguage("javascript", langJs);
hljs.registerLanguage("js", langJs);
hljs.registerLanguage("typescript", langTs);
hljs.registerLanguage("ts", langTs);
hljs.registerLanguage("json", langJson);
hljs.registerLanguage("yaml", langYaml);
hljs.registerLanguage("yml", langYaml);
hljs.registerLanguage("bash", langBash);
hljs.registerLanguage("sh", langBash);
hljs.registerLanguage("powershell", langPowershell);
hljs.registerLanguage("ps1", langPowershell);
hljs.registerLanguage("rust", langRust);
hljs.registerLanguage("rs", langRust);
hljs.registerLanguage("python", langPython);
hljs.registerLanguage("py", langPython);
hljs.registerLanguage("sql", langSql);
hljs.registerLanguage("css", langCss);
hljs.registerLanguage("html", langXml);
hljs.registerLanguage("xml", langXml);

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function createMarkdownInstance(docPath: string): MarkdownIt {
  const md: MarkdownIt = new MarkdownIt({
    html: true,
    linkify: true,
    typographer: true,
    breaks: false,
    highlight(str, lang) {
      if (lang && lang.toLowerCase() === "mermaid") {
        return `<div class="mermaid-block" data-mermaid="${encodeURIComponent(str)}"><pre class="text-inkMuted text-[11px]">Rendering Mermaid...</pre></div>`;
      }
      if (lang && hljs.getLanguage(lang)) {
        try {
          return `<pre class="hljs"><code>${hljs.highlight(str, { language: lang, ignoreIllegals: true }).value}</code></pre>`;
        } catch {
          // fallback
        }
      }
      return `<pre class="hljs"><code>${escapeHtml(str)}</code></pre>`;
    },
  });

  // Inject data-line-start / data-line-end on block tokens for accurate scroll sync
  md.core.ruler.push("inject_source_lines", (state) => {
    for (const token of state.tokens) {
      if (token.map && token.nesting !== -1) {
        token.attrSet("data-line-start", String(token.map[0] + 1));
        token.attrSet("data-line-end", String(token.map[1]));
      }
    }
  });

  // Task list checkboxes (- [ ] / - [x]) with source line attributes
  md.core.ruler.after("inject_source_lines", "interactive_task_lists", (state) => {
    const tokens = state.tokens;
    for (let i = 2; i < tokens.length; i++) {
      const inline = tokens[i];
      if (
        inline.type === "inline" &&
        tokens[i - 1]?.type === "paragraph_open" &&
        tokens[i - 2]?.type === "list_item_open"
      ) {
        const text = inline.content;
        const m = /^\[([ xX])\]\s+/.exec(text);
        if (m) {
          const checked = m[1].toLowerCase() === "x";
          const lineStart = (tokens[i - 2].map?.[0] ?? 0) + 1;
          tokens[i - 2].attrJoin("class", "task-list-item");
          inline.content = text.slice(m[0].length);
          if (inline.children && inline.children[0]?.type === "text") {
            inline.children[0].content = inline.children[0].content.slice(m[0].length);
          }
          const cbToken = new state.Token("html_inline", "", 0);
          cbToken.content = `<input type="checkbox" data-task-line="${lineStart}" ${checked ? "checked" : ""} />`;
          inline.children = [cbToken, ...(inline.children ?? [])];
        }
      }
    }
  });

  // GitHub Alerts styling ([!NOTE], [!TIP], [!WARNING], [!CAUTION])
  md.core.ruler.after("interactive_task_lists", "github_alerts", (state) => {
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length - 2; i++) {
      if (tokens[i].type === "blockquote_open" && tokens[i + 2]?.type === "inline") {
        const inline = tokens[i + 2];
        const m = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*\n?/i.exec(inline.content);
        if (m) {
          const kind = m[1].toLowerCase();
          tokens[i].attrJoin("class", `md-alert-${kind === "important" ? "note" : kind}`);
          inline.content = inline.content.slice(m[0].length);
          if (inline.children && inline.children[0]?.type === "text") {
            inline.children[0].content = inline.children[0].content.replace(
              /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/i,
              "",
            );
          }
        }
      }
    }
  });

  // Resolve relative local images via Tauri asset protocol or Mock asset map
  const defaultImageRender =
    md.renderer.rules.image ||
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

  md.renderer.rules.image = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const src = token.attrGet("src") || "";
    if (src && !/^(https?:|data:|asset:)/i.test(src)) {
      token.attrSet("src", backend.resolveAssetUrl(docPath, src));
    }
    return defaultImageRender(tokens, idx, options, env, self);
  };

  // Mermaid fenced blocks render directly without outer <pre> wrapper
  const defaultFence = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const info = token.info.trim().toLowerCase();
    if (info === "mermaid") {
      const lineStart = token.map ? token.map[0] + 1 : 1;
      return `<div class="mermaid-block" data-line-start="${lineStart}" data-mermaid="${encodeURIComponent(token.content)}"><pre class="text-inkMuted text-[11px]">Rendering Mermaid...</pre></div>\n`;
    }
    if (defaultFence) return defaultFence(tokens, idx, options, env, self);
    return self.renderToken(tokens, idx, options);
  };

  md.linkify.set({ fuzzyLink: false, fuzzyEmail: false });

  return md;
}

export async function renderMarkdownDocument(
  content: string,
  docPath: string,
  rootPath: string | null = null,
): Promise<{ html: string; hasMath: boolean; hasMermaid: boolean }> {
  const md = createMarkdownInstance(docPath);
  const hasMath = /\$\$[\s\S]+?\$\$|\$[^\s$][^$\n]*?\$/.test(content);
  const hasMermaid = /```mermaid/i.test(content);

  let processed = content;
  if (hasMath) {
    try {
      const katex = (await import("katex")).default;
      await import("katex/dist/katex.min.css");
      processed = processed.replace(/\$\$([\s\S]+?)\$\$/g, (_m, tex: string) => {
        try {
          return katex.renderToString(tex.trim(), { displayMode: true, throwOnError: false });
        } catch {
          return _m;
        }
      });
      processed = processed.replace(/\$([^\s$][^$\n]*?)\$/g, (_m, tex: string) => {
        try {
          return katex.renderToString(tex.trim(), { displayMode: false, throwOnError: false });
        } catch {
          return _m;
        }
      });
    } catch {
      // ignore katex load errors
    }
  }

  return {
    html: sanitizeAndResolveHtml(md.render(processed), docPath, rootPath),
    hasMath,
    hasMermaid,
  };
}

const BLOCKED_TAGS = new Set([
  "script",
  "iframe",
  "object",
  "embed",
  "applet",
  "base",
  "meta",
  "link",
  "form",
  "style",
]);

const URL_ATTRS = new Set([
  "href",
  "src",
  "xlink:href",
  "action",
  "formaction",
  "poster",
]);

const MEDIA_SRC_TAGS = new Set(["img", "video", "audio", "source"]);

function isDangerousUrl(value: string): boolean {
  const normalized = value.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
  return (
    normalized.startsWith("javascript:") ||
    normalized.startsWith("vbscript:") ||
    normalized.startsWith("data:text/html")
  );
}

const HEADING_TAGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);

function sanitizeAndResolveHtml(
  rawHtml: string,
  docPath: string,
  rootPath: string | null = null,
): string {
  if (typeof DOMParser === "undefined") {
    return rawHtml;
  }

  const doc = new DOMParser().parseFromString(rawHtml, "text/html");
  const elements = Array.from(doc.body.querySelectorAll("*"));
  const nextSlug = createHeadingSlugger();

  for (const el of elements) {
    const tag = el.tagName.toLowerCase();
    if (BLOCKED_TAGS.has(tag)) {
      el.remove();
      continue;
    }

    if (HEADING_TAGS.has(tag) && !el.getAttribute("id")) {
      const headingText = el.textContent?.trim() ?? "";
      if (headingText) {
        el.setAttribute("id", nextSlug(headingText));
      }
    }

    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on")) {
        el.removeAttribute(attr.name);
        continue;
      }

      if (URL_ATTRS.has(name)) {
        if (isDangerousUrl(attr.value)) {
          el.removeAttribute(attr.name);
          continue;
        }
        if (
          name === "src" &&
          MEDIA_SRC_TAGS.has(tag) &&
          attr.value &&
          !/^(https?:|data:|asset:|blob:|#|mailto:)/i.test(attr.value)
        ) {
          el.setAttribute("src", backend.resolveAssetUrl(docPath, attr.value));
        }
      } else if (name === "style") {
        const lowerStyle = attr.value.toLowerCase();
        if (lowerStyle.includes("expression(") || lowerStyle.includes("javascript:")) {
          el.removeAttribute(attr.name);
        }
      }
    }

    if (tag === "a") {
      const rawHref = el.getAttribute("href");
      if (rawHref) {
        el.setAttribute("data-href", rawHref);
        const resolved = classifyMarkdownHref(rawHref, docPath, rootPath);
        if (resolved.kind === "external") {
          el.setAttribute("rel", "noopener noreferrer");
        }
        if (!el.getAttribute("title") && resolved.kind !== "unsupported") {
          el.setAttribute("title", resolved.display);
        }
      }
    }
  }

  return doc.body.innerHTML;
}

export async function hydrateMermaidBlocks(container: HTMLElement): Promise<void> {
  const blocks = Array.from(container.querySelectorAll<HTMLElement>(".mermaid-block[data-mermaid]"));
  if (blocks.length === 0) return;

  const mermaid = (await import("mermaid")).default;
  const isDark =
    typeof document !== "undefined" && document.documentElement.dataset.theme === "darcula";
  mermaid.initialize({
    startOnLoad: false,
    theme: isDark ? "dark" : "neutral",
    securityLevel: "strict",
  });

  for (let i = 0; i < blocks.length; i++) {
    const el = blocks[i];
    const code = decodeURIComponent(el.dataset.mermaid || "");
    if (!code.trim()) continue;
    try {
      const { svg } = await mermaid.render(`houxue-mermaid-${Date.now()}-${i}`, code);
      el.innerHTML = svg;
    } catch {
      el.innerHTML = `<pre class="text-[#C93B3B] text-[12px]">Mermaid syntax error</pre>`;
    }
  }
}
