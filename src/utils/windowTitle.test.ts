import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { APP_WINDOW_TITLE, formatWindowTitle } from "./windowTitle.ts";

describe("formatWindowTitle", () => {
  it("returns app title when no workspace is open", () => {
    assert.equal(formatWindowTitle(null), APP_WINDOW_TITLE);
    assert.equal(formatWindowTitle(null, "Houxue"), APP_WINDOW_TITLE);
    assert.equal(formatWindowTitle("   ", "SomeProject"), APP_WINDOW_TITLE);
  });

  it("puts project name before app title when workspace is open", () => {
    assert.equal(formatWindowTitle("D:\\dev\\IDER", "IDER"), "IDER - Houxue");
    assert.equal(formatWindowTitle("/home/user/notes", "notes"), "notes - Houxue");
  });

  it("falls back to basename when projectName is omitted or blank", () => {
    assert.equal(formatWindowTitle("D:\\dev\\IDER"), "IDER - Houxue");
    assert.equal(formatWindowTitle("D:\\dev\\IDER\\", "   "), "IDER - Houxue");
    assert.equal(formatWindowTitle("/Users/demo/docs/", null), "docs - Houxue");
  });

  it("handles drive roots and posix root safely", () => {
    assert.equal(formatWindowTitle("D:\\"), "D: - Houxue");
    assert.equal(formatWindowTitle("/"), APP_WINDOW_TITLE);
  });
});
