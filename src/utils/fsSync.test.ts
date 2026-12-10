import assert from "node:assert/strict";
import { test } from "node:test";
import {
  affectedParentDirs,
  changedSignatures,
  seedSignatures,
  visibleDirs,
  watchableDirs,
} from "./fsSync.ts";

test("affectedParentDirs collapses siblings and is case-insensitive on Windows paths", () => {
  assert.deepEqual(
    affectedParentDirs([
      "D:\\dev\\IDER\\notes\\a.md",
      "D:\\dev\\IDER\\notes\\b.md",
      "D:\\dev\\IDER\\src\\main.tsx",
    ]),
    ["D:\\dev\\IDER\\notes", "D:\\dev\\IDER\\src"],
  );
});

test("affectedParentDirs keeps POSIX paths POSIX and drops the filesystem root", () => {
  assert.deepEqual(
    affectedParentDirs([
      "/data/user/0/com.houxue.app/workspaces/notes/a.md",
      "/data/user/0/com.houxue.app/workspaces/notes/b.md",
    ]),
    ["/data/user/0/com.houxue.app/workspaces/notes"],
  );
  assert.deepEqual(affectedParentDirs(["/a.md"]), []);
});

test("changedSignatures only reports structural moves", () => {
  const seeded = seedSignatures([
    { path: "/w/notes", modifiedMs: 100, exists: true },
    { path: "/w/src", modifiedMs: 200, exists: true },
    { path: "/w/gone", modifiedMs: 0, exists: false },
  ]);

  const same = changedSignatures(seeded, [
    { path: "/w/notes", modifiedMs: 100, exists: true },
    { path: "/w/src", modifiedMs: 200, exists: true },
    { path: "/w/gone", modifiedMs: 0, exists: false },
  ]);
  assert.deepEqual(same, []);

  const moved = changedSignatures(seeded, [
    { path: "/w/notes", modifiedMs: 150, exists: true },
    { path: "/w/src", modifiedMs: 200, exists: true },
    { path: "/w/gone", modifiedMs: 0, exists: true },
  ]);
  assert.deepEqual(moved, ["/w/notes", "/w/gone"]);
});

test("changedSignatures treats a directory that vanished as changed", () => {
  const seeded = seedSignatures([{ path: "/w/tmp", modifiedMs: 42, exists: true }]);
  assert.deepEqual(
    changedSignatures(seeded, [{ path: "/w/tmp", modifiedMs: 0, exists: false }]),
    ["/w/tmp"],
  );
});

test("watchableDirs keeps the root plus expanded dirs only", () => {
  assert.deepEqual(
    watchableDirs("/w", { "/w": true, "/w/notes": true, "/w/src": false }),
    ["/w", "/w/notes"],
  );
  assert.deepEqual(watchableDirs(null, { "/w": true }), []);
});

test("visibleDirs drops folders the tree never loaded", () => {
  const loaded = { "/w": [], "/w/notes": [] };
  assert.deepEqual(
    visibleDirs(["/w", "/w/notes", "/w/never-opened"], "/w", loaded),
    ["/w", "/w/notes"],
  );
});
