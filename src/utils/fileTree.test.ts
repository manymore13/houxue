import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildGroupedFileTree,
  collectNodeFiles,
  collectTreeDirKeys,
  flattenVisibleTreeFiles,
} from "./fileTree.ts";

interface TestFile {
  path: string;
  name: string;
}

describe("buildGroupedFileTree", () => {
  it("returns an empty array for empty input", () => {
    assert.deepEqual(buildGroupedFileTree([]), []);
  });

  it("sorts root-level files alphabetically (case-insensitive)", () => {
    const files: TestFile[] = [
      { path: "zeta.md", name: "zeta.md" },
      { path: "alpha.ts", name: "alpha.ts" },
      { path: "Beta.rs", name: "Beta.rs" },
    ];
    const tree = buildGroupedFileTree(files);
    assert.deepEqual(
      tree.map((n) => n.name),
      ["alpha.ts", "Beta.rs", "zeta.md"],
    );
    assert.ok(tree.every((n) => !n.isDir && n.fileCount === 1));
  });

  it("groups nested files, sorts directories before files, and aggregates counts lazily", () => {
    const files: TestFile[] = [
      { path: "Cargo.toml", name: "Cargo.toml" },
      { path: "docs/guide.md", name: "guide.md" },
      { path: "crates/a.rs", name: "a.rs" },
      { path: "crates/b.rs", name: "b.rs" },
    ];
    const tree = buildGroupedFileTree(files);
    assert.deepEqual(
      tree.map((n) => `${n.isDir ? "D" : "F"}:${n.name}(${n.fileCount})`),
      ["D:crates(2)", "D:docs(1)", "F:Cargo.toml(1)"],
    );
    assert.deepEqual(
      collectNodeFiles(tree[0]).map((f) => f.path),
      ["crates/a.rs", "crates/b.rs"],
    );
  });

  it("compacts single-child empty middle directories", () => {
    const files: TestFile[] = [
      { path: "crates/vela-core/src/agent/events.rs", name: "events.rs" },
      { path: "crates/vela-core/src/agent/runner.rs", name: "runner.rs" },
    ];
    const tree = buildGroupedFileTree(files);
    assert.equal(tree.length, 1);
    assert.equal(tree[0].name, "crates/vela-core/src/agent");
    assert.equal(tree[0].key, "dir:crates/vela-core/src/agent");
    assert.equal(tree[0].path, "crates/vela-core/src/agent");
    assert.equal(tree[0].fileCount, 2);
    assert.deepEqual(
      tree[0].children.map((n) => n.name),
      ["events.rs", "runner.rs"],
    );
  });

  it("normalizes Windows backslash separators", () => {
    const files: TestFile[] = [
      { path: "crates\\vela-bridge\\src\\lib.rs", name: "lib.rs" },
      { path: "crates\\vela-bridge\\Cargo.toml", name: "Cargo.toml" },
    ];
    const tree = buildGroupedFileTree(files);
    assert.equal(tree.length, 1);
    assert.equal(tree[0].name, "crates/vela-bridge");
    assert.equal(tree[0].path, "crates/vela-bridge");
    assert.equal(tree[0].fileCount, 2);
    assert.equal(tree[0].children[0].name, "src");
    assert.equal(tree[0].children[1].name, "Cargo.toml");
  });

  it("builds and flattens 5,000 nested entries accurately", () => {
    const files: TestFile[] = [];
    for (let i = 0; i < 5000; i++) {
      const top = `pkg-${i % 10}`;
      const sub = `mod-${Math.floor(i / 10) % 25}`;
      const name = `file_${String(i).padStart(4, "0")}.ts`;
      files.push({ path: `${top}/src/${sub}/${name}`, name });
    }

    const tree = buildGroupedFileTree(files);
    assert.equal(tree.length, 10);
    assert.equal(
      tree.reduce((sum, n) => sum + n.fileCount, 0),
      5000,
    );
    assert.equal(tree[0].name, "pkg-0/src");
    assert.equal(collectNodeFiles(tree[0]).length, 500);

    const collapsed = { "changes:dir:pkg-0/src": true };
    const visible = flattenVisibleTreeFiles(tree, collapsed, "changes:");
    assert.equal(visible.length, 4500);
  });
});

describe("collectTreeDirKeys & flattenVisibleTreeFiles", () => {
  it("collects nested directory keys with optional prefix", () => {
    const files: TestFile[] = [
      { path: "src/a.ts", name: "a.ts" },
      { path: "src/sub/b.ts", name: "b.ts" },
      { path: "README.md", name: "README.md" },
    ];
    const tree = buildGroupedFileTree(files);
    assert.deepEqual(collectTreeDirKeys(tree, "changes:"), [
      "changes:dir:src",
      "changes:dir:src/sub",
    ]);
  });

  it("flattens visible files in display order and skips collapsed subtrees", () => {
    const files: TestFile[] = [
      { path: "README.md", name: "README.md" },
      { path: "src/sub/b.ts", name: "b.ts" },
      { path: "src/a.ts", name: "a.ts" },
      { path: "docs/index.md", name: "index.md" },
    ];
    const tree = buildGroupedFileTree(files);

    assert.deepEqual(
      flattenVisibleTreeFiles(tree, {}, "changes:").map((f) => f.path),
      ["docs/index.md", "src/sub/b.ts", "src/a.ts", "README.md"],
    );

    assert.deepEqual(
      flattenVisibleTreeFiles(tree, { "changes:dir:src/sub": true }, "changes:").map((f) => f.path),
      ["docs/index.md", "src/a.ts", "README.md"],
    );

    // Different section prefix must not collapse this section's directories
    assert.deepEqual(
      flattenVisibleTreeFiles(tree, { "staged:dir:src": true }, "changes:").map((f) => f.path),
      ["docs/index.md", "src/sub/b.ts", "src/a.ts", "README.md"],
    );
  });
});
