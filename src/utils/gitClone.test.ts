import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyCloneError,
  formatCloneBytes,
  formatElapsedSeconds,
  isCloneCancelledError,
  isCloneStalled,
} from "./gitClone.ts";

test("classifyCloneError identifies common failure categories", () => {
  assert.equal(classifyCloneError("Clone cancelled."), "cancelled");
  assert.equal(isCloneCancelledError("Clone cancelled."), true);
  assert.equal(
    classifyCloneError("fatal: unable to access: Could not resolve host: github.com"),
    "dns",
  );
  assert.equal(
    classifyCloneError("fatal: Failed to connect to github.com port 443: Timed out"),
    "network",
  );
  assert.equal(
    classifyCloneError(
      "fatal: Failed to connect to github.com port 443: Timed out\nNetwork connection failed or timed out. Check your internet connection, VPN, or proxy settings and retry.",
    ),
    "network",
  );
  assert.equal(
    classifyCloneError("fatal: unable to access: Could not resolve proxy: 127.0.0.1"),
    "proxy",
  );
  assert.equal(
    classifyCloneError("SSL certificate problem: unable to get local issuer certificate"),
    "tls",
  );
  assert.equal(
    classifyCloneError("fatal: Authentication failed for 'https://github.com/u/r.git'"),
    "auth",
  );
  assert.equal(
    classifyCloneError("fatal: repository 'https://github.com/u/missing.git/' not found"),
    "notFound",
  );
  assert.equal(
    classifyCloneError("fatal: Remote branch nope not found in upstream origin"),
    "branchNotFound",
  );
  assert.equal(classifyCloneError("目标目录非空，无法克隆: /tmp/foo"), "nonEmpty");
  assert.equal(classifyCloneError("unexpected error"), "unknown");
});

test("formatCloneBytes formats sizes cleanly", () => {
  assert.equal(formatCloneBytes(0), "0 B");
  assert.equal(formatCloneBytes(512), "512 B");
  assert.equal(formatCloneBytes(2048), "2.0 KB");
  assert.equal(formatCloneBytes(1.5 * 1024 * 1024), "1.50 MB");
  assert.equal(formatCloneBytes(2.25 * 1024 * 1024 * 1024), "2.25 GB");
});

test("formatElapsedSeconds and stall detection", () => {
  assert.equal(formatElapsedSeconds(0), "0:00");
  assert.equal(formatElapsedSeconds(9), "0:09");
  assert.equal(formatElapsedSeconds(65), "1:05");
  assert.equal(isCloneStalled(14_999), false);
  assert.equal(isCloneStalled(15_000), true);
});
