import assert from "node:assert/strict";
import { test } from "node:test";
import {
  compactCommitRefs,
  formatIdeaShortHash,
  parseCommitRefs,
} from "./gitRefs.ts";

test("parseCommitRefs splits HEAD -> main, skips origin/HEAD, and orders IDEA-style", () => {
  const parsed = parseCommitRefs("HEAD -> main, origin/main, origin/HEAD", {
    localBranches: new Set(["main", "feat/mobile-platform"]),
    remoteBranches: new Set(["origin/main", "origin/feat/mobile-platform"]),
  });

  assert.deepEqual(parsed, [
    { label: "HEAD", kind: "head" },
    { label: "main", kind: "local" },
    { label: "origin/main", kind: "remote" },
  ]);
});

test("parseCommitRefs keeps local slash branches classified as local", () => {
  const parsed = parseCommitRefs("feat/mobile-platform", {
    localBranches: new Set(["main", "feat/mobile-platform"]),
    remoteBranches: new Set(["origin/main"]),
  });

  assert.deepEqual(parsed, [{ label: "feat/mobile-platform", kind: "local" }]);
});

test("parseCommitRefs handles detached HEAD and tags", () => {
  const parsed = parseCommitRefs("tag: v0.2.1, HEAD, upstream/HEAD -> upstream/main");

  assert.deepEqual(parsed, [
    { label: "HEAD", kind: "head" },
    { label: "v0.2.1", kind: "tag" },
  ]);
});

test("compactCommitRefs pairs local branch with matching remote as 'origin & main'", () => {
  const refs = parseCommitRefs("HEAD -> main, origin/main, origin/HEAD", {
    localBranches: new Set(["main"]),
    remoteBranches: new Set(["origin/main"]),
  });
  const compact = compactCommitRefs(refs);

  assert.equal(compact.label, "origin & main");
  assert.deepEqual(
    compact.icons.map((i) => `${i.kind}:${i.label}`),
    ["head:HEAD", "local:main", "remote:origin/main"],
  );
});

test("compactCommitRefs handles detached HEAD alone", () => {
  const refs = parseCommitRefs("HEAD");
  const compact = compactCommitRefs(refs);

  assert.equal(compact.label, "HEAD");
  assert.equal(compact.icons.length, 1);
});

test("formatIdeaShortHash uses 8 characters like IntelliJ IDEA", () => {
  assert.equal(
    formatIdeaShortHash("7189c516cebb34df4c089c4a7c3d14262808f96c", "7189c51"),
    "7189c516",
  );
  assert.equal(formatIdeaShortHash("abc", "abc"), "abc");
});
