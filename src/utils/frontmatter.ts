export interface FrontmatterEntry {
  key: string;
  value: string | string[];
  isMultiline?: boolean;
}

export interface ParsedFrontmatter {
  /** 1-based line number of the closing delimiter (`---` or `...`). */
  endLine: number;
  /** Character offset in the original string where the body begins (after the closing delimiter's newline). */
  bodyStartOffset: number;
  rawYaml: string;
  entries: FrontmatterEntry[];
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2) {
    if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
      return trimmed
        .slice(1, -1)
        .replace(/\\n/g, "\n")
        .replace(/\\t/g, "\t")
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, "\\");
    }
    if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
      return trimmed.slice(1, -1).replace(/''/g, "'");
    }
  }
  return trimmed;
}

function parseFlowArray(raw: string): string[] | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return null;
  const inner = trimmed.slice(1, -1).trim();
  if (!inner) return [];
  const items: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (quote) {
      if (ch === "\\" && quote === '"' && i + 1 < inner.length) {
        current += ch + inner[i + 1];
        i++;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === ",") {
      const val = unquoteYamlScalar(current);
      if (val) items.push(val);
      current = "";
    } else {
      current += ch;
    }
  }
  const last = unquoteYamlScalar(current);
  if (last) items.push(last);
  return items;
}

const KEY_LINE_RE = /^([A-Za-z0-9_\u4e00-\u9fff.-]+)\s*:(?:\s+(.*)|\s*)$/;

function parseYamlEntries(lines: string[]): FrontmatterEntry[] {
  const entries: FrontmatterEntry[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      i++;
      continue;
    }

    const match = KEY_LINE_RE.exec(rawLine);
    if (!match) {
      i++;
      continue;
    }

    const key = match[1].trim();
    const rest = (match[2] ?? "").trim();

    // Block scalar (|, >, |-, >-, |+, >+)
    if (/^[|>][+-]?\d*$/.test(rest)) {
      const folded = rest.startsWith(">");
      const blockLines: string[] = [];
      let baseIndent: number | null = null;
      i++;
      while (i < lines.length) {
        const nextLine = lines[i];
        if (!nextLine.trim()) {
          blockLines.push("");
          i++;
          continue;
        }
        const indentMatch = /^(\s+)/.exec(nextLine);
        if (!indentMatch) break;
        const indent = indentMatch[1].length;
        if (baseIndent === null) baseIndent = indent;
        if (indent < baseIndent) break;
        blockLines.push(nextLine.slice(baseIndent));
        i++;
      }
      while (blockLines.length > 0 && blockLines[blockLines.length - 1] === "") {
        blockLines.pop();
      }
      const joined = folded ? blockLines.join(" ").replace(/\s+/g, " ").trim() : blockLines.join("\n");
      entries.push({ key, value: joined, isMultiline: !folded && blockLines.length > 1 });
      continue;
    }

    // Empty value on key line -> check for block list or nested mapping
    if (rest === "") {
      const listItems: string[] = [];
      const nestedLines: string[] = [];
      let j = i + 1;
      while (j < lines.length) {
        const nextLine = lines[j];
        if (!nextLine.trim()) {
          j++;
          continue;
        }
        const listMatch = /^\s*-\s+(.*)$/.exec(nextLine);
        if (listMatch) {
          listItems.push(unquoteYamlScalar(listMatch[1]));
          j++;
          continue;
        }
        if (/^\s+/.test(nextLine)) {
          nestedLines.push(nextLine.trim());
          j++;
          continue;
        }
        break;
      }

      if (listItems.length > 0) {
        entries.push({ key, value: listItems });
        i = j;
        continue;
      }
      if (nestedLines.length > 0) {
        entries.push({
          key,
          value: nestedLines.join("\n"),
          isMultiline: nestedLines.length > 1,
        });
        i = j;
        continue;
      }
      entries.push({ key, value: "" });
      i++;
      continue;
    }

    // Inline flow array: [a, b, c]
    const flowArr = parseFlowArray(rest);
    if (flowArr !== null) {
      entries.push({ key, value: flowArr });
      i++;
      continue;
    }

    // Standard scalar (possibly spanning indented continuation lines or unclosed double quote)
    let combined = rest;
    const startsDouble = rest.startsWith('"') && !(rest.length >= 2 && rest.endsWith('"'));
    const startsSingle = rest.startsWith("'") && !(rest.length >= 2 && rest.endsWith("'"));
    let j = i + 1;
    if (startsDouble || startsSingle) {
      const quoteChar = startsDouble ? '"' : "'";
      while (j < lines.length) {
        const cont = lines[j].trim();
        combined += " " + cont;
        j++;
        if (cont.endsWith(quoteChar)) break;
      }
    } else {
      while (j < lines.length) {
        const nextLine = lines[j];
        if (/^\s+\S/.test(nextLine) && !/^\s*-\s+/.test(nextLine)) {
          combined += " " + nextLine.trim();
          j++;
        } else {
          break;
        }
      }
    }

    entries.push({ key, value: unquoteYamlScalar(combined) });
    i = j;
  }

  return entries;
}

/**
 * Extracts leading YAML frontmatter (`--- ... ---` or `--- ... ...`) from a Markdown document.
 * Returns `null` if the document does not begin with a valid YAML frontmatter block.
 */
export function parseYamlFrontmatter(content: string): ParsedFrontmatter | null {
  if (!content) return null;

  const hasBom = content.charCodeAt(0) === 0xfeff;
  const startOffset = hasBom ? 1 : 0;

  // Opening delimiter must be `---` on the very first line
  const firstNewline = content.indexOf("\n", startOffset);
  if (firstNewline === -1) return null;

  const firstLine = content.slice(startOffset, firstNewline).replace(/\r$/, "");
  if (!/^---[ \t]*$/.test(firstLine)) return null;

  const yamlLines: string[] = [];
  let cursor = firstNewline + 1;
  let lineNum = 2; // 1-based line number of current line

  while (cursor <= content.length) {
    const nextNewline = content.indexOf("\n", cursor);
    const lineEnd = nextNewline === -1 ? content.length : nextNewline;
    const line = content.slice(cursor, lineEnd).replace(/\r$/, "");

    if (/^(?:---|\.\.\.)[ \t]*$/.test(line)) {
      if (yamlLines.length === 0) return null;
      const entries = parseYamlEntries(yamlLines);
      if (entries.length === 0) return null;
      const bodyStartOffset = nextNewline === -1 ? content.length : nextNewline + 1;
      return {
        endLine: lineNum,
        bodyStartOffset,
        rawYaml: yamlLines.join("\n"),
        entries,
      };
    }

    yamlLines.push(line);
    if (nextNewline === -1) break;
    cursor = nextNewline + 1;
    lineNum++;
  }

  return null;
}

export function renderFrontmatterHtml(fm: ParsedFrontmatter): string {
  const rows = fm.entries
    .map((entry) => {
      const keyHtml = `<div class="md-frontmatter-key">${escapeHtml(entry.key)}</div>`;
      let valHtml: string;
      if (Array.isArray(entry.value)) {
        const pills = entry.value
          .map((item) => `<span class="md-frontmatter-tag">${escapeHtml(item)}</span>`)
          .join("");
        valHtml = `<div class="md-frontmatter-value md-frontmatter-tags">${pills || '<span class="md-frontmatter-empty">—</span>'}</div>`;
      } else if (entry.value === "") {
        valHtml = `<div class="md-frontmatter-value"><span class="md-frontmatter-empty">—</span></div>`;
      } else {
        const cls = entry.isMultiline
          ? "md-frontmatter-value md-frontmatter-multiline"
          : "md-frontmatter-value";
        valHtml = `<div class="${cls}">${escapeHtml(entry.value)}</div>`;
      }
      return `<div class="md-frontmatter-row">${keyHtml}${valHtml}</div>`;
    })
    .join("");

  return (
    `<details open class="md-frontmatter" data-line-start="1" data-line-end="${fm.endLine}">` +
    `<summary class="md-frontmatter-header">` +
    `<span class="md-frontmatter-title">Frontmatter</span>` +
    `<span class="md-frontmatter-count">${fm.entries.length}</span>` +
    `</summary>` +
    `<div class="md-frontmatter-body">${rows}</div>` +
    `</details>\n`
  );
}
