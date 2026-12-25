import assert from "node:assert/strict";
import test from "node:test";
import { parseYamlFrontmatter, renderFrontmatterHtml } from "./frontmatter.ts";

test("parses standard YAML frontmatter with quoted Chinese strings and preserves body offset", () => {
  const md = [
    "---",
    'title: "亏 100 块为何比赚 100 块更痛？"',
    'summary: "从 Kahneman & Tversky (1979) 到 Gal & Rucker (2018)"',
    'episode: "EP001"',
    'category: "决策与认知"',
    'status: "verifying"',
    'cover: "./assets/cover.webp"',
    "---",
    "",
    "# 正文标题",
  ].join("\n");

  const fm = parseYamlFrontmatter(md);
  assert.ok(fm);
  assert.equal(fm.endLine, 8);
  assert.equal(md.slice(fm.bodyStartOffset), "\n# 正文标题");
  assert.equal(fm.entries.length, 6);
  assert.deepEqual(fm.entries[0], {
    key: "title",
    value: "亏 100 块为何比赚 100 块更痛？",
  });
  assert.deepEqual(fm.entries[5], {
    key: "cover",
    value: "./assets/cover.webp",
  });

  const html = renderFrontmatterHtml(fm);
  assert.match(html, /class="md-frontmatter"/);
  assert.match(html, /data-line-start="1" data-line-end="8"/);
  assert.match(html, /EP001/);
  assert.doesNotMatch(html, /<h2/i);
});

test("parses flow arrays, block lists, block scalars, and CRLF line endings", () => {
  const md = [
    "---",
    'tags: [决策, "认知偏差", behavioral]',
    "authors:",
    "  - Kahneman",
    "  - Tversky",
    "notes: |",
    "  line one",
    "  line two",
    "---",
    "Body",
  ].join("\r\n");

  const fm = parseYamlFrontmatter(md);
  assert.ok(fm);
  assert.equal(fm.endLine, 9);
  assert.equal(md.slice(fm.bodyStartOffset), "Body");
  assert.deepEqual(fm.entries[0], {
    key: "tags",
    value: ["决策", "认知偏差", "behavioral"],
  });
  assert.deepEqual(fm.entries[1], {
    key: "authors",
    value: ["Kahneman", "Tversky"],
  });
  assert.deepEqual(fm.entries[2], {
    key: "notes",
    value: "line one\nline two",
    isMultiline: true,
  });
});

test("ignores horizontal rules and non-YAML blocks", () => {
  const hrOnly = "---\n\nHello world\n\n---\n";
  assert.equal(parseYamlFrontmatter(hrOnly), null);

  const emptyBlock = "---\n---\nHello";
  assert.equal(parseYamlFrontmatter(emptyBlock), null);

  const unclosed = "---\ntitle: Hello\nNo closing delimiter";
  assert.equal(parseYamlFrontmatter(unclosed), null);
});

test("escapes HTML inside frontmatter values", () => {
  const md = '---\ntitle: "<script>alert(1)</script>"\n---\nBody';
  const fm = parseYamlFrontmatter(md);
  assert.ok(fm);
  const html = renderFrontmatterHtml(fm);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});
