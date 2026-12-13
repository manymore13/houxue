import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCommitGraph } from "./gitGraph.ts";

test("buildCommitGraph renders linear history in a single lane", () => {
  const layout = buildCommitGraph([
    { hash: "c3", parents: ["c2"] },
    { hash: "c2", parents: ["c1"] },
    { hash: "c1", parents: [] },
  ]);

  assert.equal(layout.maxCols, 1);
  assert.equal(layout.rows[0].nodeCol, 0);
  assert.equal(layout.rows[0].upperSegments.length, 0);
  assert.equal(layout.rows[0].lowerSegments.length, 1);
  assert.equal(layout.rows[1].upperSegments.length, 1);
  assert.equal(layout.rows[1].lowerSegments.length, 1);
  assert.equal(layout.rows[2].upperSegments.length, 1);
  assert.equal(layout.rows[2].lowerSegments.length, 0);
});

test("buildCommitGraph forks merge commits into a second lane and rejoins at base", () => {
  // m1 merges f1 into base0 (m1 -> [b1, f1], f1 -> [base0], b1 -> [base0], base0 -> [])
  const layout = buildCommitGraph([
    { hash: "m1", parents: ["b1", "f1"] },
    { hash: "f1", parents: ["base0"] },
    { hash: "b1", parents: ["base0"] },
    { hash: "base0", parents: [] },
  ]);

  assert.equal(layout.maxCols, 2);

  // Merge commit on col 0 forks to col 0 (b1) and col 1 (f1) with distinct colors
  assert.equal(layout.rows[0].nodeCol, 0);
  assert.equal(layout.rows[0].lowerSegments.length, 2);
  assert.equal(layout.rows[0].lowerSegments[0].toCol, 0);
  assert.equal(layout.rows[0].lowerSegments[1].toCol, 1);
  assert.notEqual(layout.rows[0].lowerSegments[0].color, layout.rows[0].lowerSegments[1].color);

  // Side-branch commit f1 is on col 1 while col 0 passes through vertically
  assert.equal(layout.rows[1].nodeCol, 1);
  assert.equal(layout.rows[1].passThroughLanes.length, 1);
  assert.equal(layout.rows[1].passThroughLanes[0].col, 0);

  // b1 is on col 0 and stays straight on col 0 (leftmost trunk keeps its lane and color)
  assert.equal(layout.rows[2].nodeCol, 0);
  assert.equal(layout.rows[2].lowerSegments[0].toCol, 0);
  assert.equal(layout.rows[2].nodeColor, layout.rows[0].nodeColor);

  // base0 lands on col 0 (same trunk color) with col 1 merging into col 0
  assert.equal(layout.rows[3].nodeCol, 0);
  assert.equal(layout.rows[3].nodeColor, layout.rows[0].nodeColor);
  assert.equal(layout.rows[3].upperSegments.length, 2);
  assert.equal(layout.rows[3].lowerSegments.length, 0);

  // Two parallel branches must use exactly 2 distinct colors total
  const uniqueColors = new Set(layout.rows.map((r) => r.nodeColor));
  assert.equal(uniqueColors.size, 2);
});

test("buildCommitGraph falls back to linear chaining when parents are omitted", () => {
  const layout = buildCommitGraph([{ hash: "a" }, { hash: "b" }]);
  assert.equal(layout.maxCols, 1);
  assert.equal(layout.rows[0].lowerSegments.length, 1);
  assert.equal(layout.rows[1].upperSegments.length, 1);
  assert.equal(layout.rows[1].lowerSegments.length, 0);
});
