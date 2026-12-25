import { backend } from "../services/backend";
import { renderMarkdownDocument } from "./markdownRenderer";

function escapeTitle(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function buildStandaloneHtml(
  title: string,
  docPath: string,
  markdown: string,
): Promise<string> {
  const { html: bodyHtml } = await renderMarkdownDocument(markdown, docPath);
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeTitle(title)}</title>
  <style>
    :root {
      color-scheme: light;
    }
    body {
      margin: 0;
      padding: 40px 24px 64px;
      background: #ffffff;
      color: #080808;
      font-family: "Segoe UI", "Microsoft YaHei UI", system-ui, -apple-system, sans-serif;
      font-size: 15px;
      line-height: 1.72;
    }
    .doc-container {
      max-width: 820px;
      margin: 0 auto;
    }
    h1, h2, h3, h4, h5, h6 {
      color: #080808;
      font-weight: 600;
      line-height: 1.3;
      margin-top: 1.5em;
      margin-bottom: 0.6em;
    }
    h1 { font-size: 2em; padding-bottom: 0.3em; border-bottom: 1px solid #d9d9d9; }
    h2 { font-size: 1.5em; padding-bottom: 0.25em; border-bottom: 1px solid #e5e5e5; }
    h3 { font-size: 1.2em; }
    p { margin: 0.8em 0; }
    a { color: #2470b3; text-decoration: none; }
    a:hover { text-decoration: underline; }
    code {
      font-family: "JetBrains Mono", "Cascadia Mono", Consolas, monospace;
      font-size: 0.9em;
      background: #f2f2f2;
      padding: 0.15em 0.38em;
      border-radius: 3px;
    }
    pre {
      background: #f7f8fa;
      border: 1px solid #e2e5ea;
      border-radius: 4px;
      padding: 12px 14px;
      overflow-x: auto;
    }
    pre code {
      background: transparent;
      padding: 0;
      color: #080808;
    }
    .md-frontmatter {
      margin: 0 0 1.25em;
      border: 1px solid #e2e5ea;
      border-radius: 4px;
      background: #f8f9fb;
      overflow: hidden;
      font-size: 13px;
    }
    .md-frontmatter-header {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 12px;
      background: #f0f2f5;
      border-bottom: 1px solid #e2e5ea;
      color: #595959;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      cursor: pointer;
    }
    .md-frontmatter-count { padding: 0 5px; border-radius: 9px; background: #e2e6ec; font-size: 10px; }
    .md-frontmatter-row {
      display: grid;
      grid-template-columns: minmax(96px, 132px) minmax(0, 1fr);
      gap: 12px;
      padding: 6px 12px;
      border-bottom: 1px solid #eceef2;
    }
    .md-frontmatter-row:last-child { border-bottom: none; }
    .md-frontmatter-key { font-family: "JetBrains Mono", Consolas, monospace; font-size: 12px; font-weight: 600; color: #5c6672; }
    .md-frontmatter-tags { display: flex; flex-wrap: wrap; gap: 5px; }
    .md-frontmatter-tag { padding: 1px 7px; border-radius: 3px; background: #ebf2fa; border: 1px solid #cfe0f0; color: #245b96; font-size: 12px; }
    .hljs-comment, .hljs-quote { color: #8c8c8c; font-style: italic; }
    .hljs-keyword, .hljs-selector-tag, .hljs-built_in, .hljs-doctag, .hljs-tag, .hljs-name { color: #0033b3; font-weight: 500; }
    .hljs-string, .hljs-regexp, .hljs-addition, .hljs-template-tag { color: #067d17; }
    .hljs-number, .hljs-literal, .hljs-symbol, .hljs-bullet, .hljs-link { color: #1750eb; }
    .hljs-attr, .hljs-attribute, .hljs-property, .hljs-variable, .hljs-template-variable { color: #871094; }
    .hljs-title, .hljs-section { color: #00627a; }
    .hljs-meta { color: #9e880d; }
    .hljs-deletion { color: #c93b3b; background: #fff0f0; }
    blockquote {
      margin: 1em 0;
      padding: 0.4em 1em;
      border-left: 3px solid #2675bf;
      background: #f7f9fc;
      color: #4a4a4a;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 1em 0;
    }
    th, td {
      border: 1px solid #d1d1d1;
      padding: 6px 10px;
      text-align: left;
    }
    th {
      background: #f2f2f2;
      font-weight: 600;
    }
    img {
      max-width: 100%;
      height: auto;
      border-radius: 3px;
    }
    hr {
      border: none;
      border-top: 1px solid #d9d9d9;
      margin: 1.5em 0;
    }
    @media print {
      body { padding: 0; }
      .doc-container { max-width: none; }
    }
  </style>
</head>
<body>
  <article class="doc-container">
    ${bodyHtml}
  </article>
</body>
</html>
`;
}

export async function exportMarkdownToHtml(
  tabName: string,
  docPath: string,
  markdown: string,
): Promise<string | null> {
  const baseName = tabName.replace(/\.(md|markdown)$/i, "");
  const defaultFileName = `${baseName}.html`;
  const html = await buildStandaloneHtml(baseName, docPath, markdown);

  if (backend.isTauri) {
    const targetPath = await backend.saveFileDialog(defaultFileName, "HTML Document", ["html", "htm"]);
    if (!targetPath) return null;
    await backend.writeFile(targetPath, html);
    return targetPath;
  }

  // Browser fallback: trigger file download
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = defaultFileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return defaultFileName;
}
