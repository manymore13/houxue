import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isDocContentEqual, normalizeToLf, restoreLineEndings } from "./eol.ts";

describe("eol helpers", () => {
  it("normalizes CRLF and CR to LF", () => {
    assert.equal(normalizeToLf("a\r\nb\rc\nd"), "a\nb\nc\nd");
    assert.equal(normalizeToLf(""), "");
    assert.equal(normalizeToLf("plain"), "plain");
  });

  it("treats CRLF and LF representations of identical text as equal", () => {
    assert.equal(isDocContentEqual("line1\nline2\n", "line1\r\nline2\r\n"), true);
    assert.equal(isDocContentEqual("line1\nline2", "line1\rline2"), true);
    assert.equal(isDocContentEqual("line1\nline2", "line1\r\nline3"), false);
  });

  it("restores CRLF line endings when requested and keeps LF otherwise", () => {
    assert.equal(restoreLineEndings("a\nb\nc\n", "CRLF"), "a\r\nb\r\nc\r\n");
    assert.equal(restoreLineEndings("a\nb\nc\n", "LF"), "a\nb\nc\n");
    assert.equal(restoreLineEndings("a\r\nb\nc", "CRLF"), "a\r\nb\r\nc");
    assert.equal(restoreLineEndings("", "CRLF"), "");
  });
});
