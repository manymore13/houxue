import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { enMessages, translate, zhCNMessages } from "./messages.ts";

function extractPlaceholders(value: string): string[] {
  const matches = value.match(/\{(\w+)\}/g) ?? [];
  return [...new Set(matches)].sort();
}

describe("i18n dictionaries", () => {
  const enKeys = Object.keys(enMessages).sort();
  const zhKeys = Object.keys(zhCNMessages).sort();

  it("has exact key parity between en and zh-CN", () => {
    assert.deepEqual(zhKeys, enKeys);
  });

  it("has no empty values", () => {
    for (const key of enKeys) {
      assert.ok(
        enMessages[key as keyof typeof enMessages].trim().length > 0,
        `en key "${key}" is empty`,
      );
      assert.ok(
        zhCNMessages[key as keyof typeof zhCNMessages].trim().length > 0,
        `zh-CN key "${key}" is empty`,
      );
    }
  });

  it("preserves identical interpolation placeholders", () => {
    for (const key of enKeys) {
      const k = key as keyof typeof enMessages;
      const enVars = extractPlaceholders(enMessages[k]);
      const zhVars = extractPlaceholders(zhCNMessages[k]);
      assert.deepEqual(zhVars, enVars, `placeholder mismatch for key "${key}"`);
    }
  });

  it("interpolates variables and preserves unknown tokens", () => {
    assert.equal(
      translate("zh-CN", "status.reloadedFiles", { count: 3 }),
      "已从磁盘重新加载 3 个文件",
    );
    assert.equal(
      translate("en", "status.reloadedFiles", { count: 3 }),
      "Reloaded 3 open file(s) from disk",
    );
    assert.equal(
      translate("zh-CN", "statusBar.spaces", {}),
      "{count} 空格",
    );
  });
});
