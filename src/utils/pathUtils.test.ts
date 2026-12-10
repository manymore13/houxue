import assert from "node:assert/strict";
import { test } from "node:test";
import {
  basename,
  dirname,
  isAbsolutePath,
  isPathInside,
  isSamePath,
  joinPath,
  normalizePath,
  pathKey,
  relativeTo,
} from "./pathUtils.ts";

// The tablet reports POSIX paths while the desktop reports Windows paths; both
// travel through the same UI layer, so every helper has to stay flavour-correct.

test("joinPath keeps POSIX paths POSIX", () => {
  assert.equal(
    joinPath("/data/user/0/com.houxue.app/workspaces/notes", "a.md"),
    "/data/user/0/com.houxue.app/workspaces/notes/a.md",
  );
});

test("joinPath keeps Windows paths Windows", () => {
  assert.equal(joinPath("C:\\dev\\IDER", "src\\main.ts"), "C:\\dev\\IDER\\src\\main.ts");
});

test("joinPath accepts mixed separators and normalises to the base flavour", () => {
  assert.equal(joinPath("C:/dev/IDER/", "src/features/a.ts"), "C:\\dev\\IDER\\src\\features\\a.ts");
  assert.equal(joinPath("/data/app/", "src\\features\\a.ts"), "/data/app/src/features/a.ts");
});

test("joinPath tolerates empty segments and repeated separators", () => {
  assert.equal(joinPath("/data/app", "", "x", "y.md"), "/data/app/x/y.md");
  assert.equal(joinPath("/data//app///", "x.md"), "/data/app/x.md");
});

test("joinPath resolves dot segments instead of emitting them", () => {
  assert.equal(joinPath("/data/app/notes", "..", "other.md"), "/data/app/other.md");
  assert.equal(joinPath("C:\\dev\\IDER", ".", "a.md"), "C:\\dev\\IDER\\a.md");
});

test("joinPath keeps the drive root and UNC roots intact", () => {
  assert.equal(joinPath("C:\\", "a"), "C:\\a");
  assert.equal(joinPath("\\\\server\\share", "a.txt"), "\\\\server\\share\\a.txt");
});

test("joinPath lets an absolute later segment replace the base", () => {
  assert.equal(joinPath("/data/app", "/sdcard/x.md"), "/sdcard/x.md");
  assert.equal(joinPath("C:\\a", "D:\\b"), "D:\\b");
});

test("normalizePath collapses separators and dot segments, drops trailing slash", () => {
  assert.equal(normalizePath("/data//app/./notes/"), "/data/app/notes");
  assert.equal(normalizePath("C:/dev/IDER/./src/"), "C:\\dev\\IDER\\src");
  assert.equal(normalizePath("/"), "/");
  assert.equal(normalizePath("C:\\"), "C:\\");
});

test("dirname and basename are flavour-aware", () => {
  assert.equal(dirname("/data/app/a.md"), "/data/app");
  assert.equal(basename("/data/app/a.md"), "a.md");
  assert.equal(dirname("C:\\dev\\IDER\\a.md"), "C:\\dev\\IDER");
  assert.equal(basename("C:\\dev\\IDER\\a.md"), "a.md");
  assert.equal(dirname("/a"), "/");
  assert.equal(basename("/"), "");
});

test("relativeTo returns a forward-slash relative path inside the root", () => {
  assert.equal(relativeTo("/data/app", "/data/app/notes/a.md"), "notes/a.md");
  assert.equal(relativeTo("C:\\dev\\IDER", "C:\\dev\\IDER\\src\\a.ts"), "src/a.ts");
  assert.equal(relativeTo("/", "/a/b"), "a/b");
});

test("relativeTo returns null outside the root", () => {
  assert.equal(relativeTo("/data/app", "/data/application/a.md"), null);
  assert.equal(relativeTo("/data/app", "/sdcard/a.md"), null);
});

test("isPathInside respects segment boundaries", () => {
  assert.equal(isPathInside("/data/app", "/data/app/notes/a.md"), true);
  assert.equal(isPathInside("/data/app", "/data/application/a.md"), false);
  assert.equal(isPathInside("/data/app", "/data/app"), false);
  assert.equal(isPathInside("C:\\dev\\ID", "C:\\dev\\IDER\\a"), false);
});

test("isSamePath is case-insensitive on Windows only", () => {
  assert.equal(isSamePath("C:\\DEV\\a.md", "C:\\dev\\A.md"), true);
  assert.equal(isSamePath("/data/App/a.md", "/data/app/a.md"), false);
});

test("pathKey gives a stable map key per flavour", () => {
  assert.equal(pathKey("C:/Dev/IDER/a.md"), "c:\\dev\\ider\\a.md");
  assert.equal(pathKey("/data/App/a.md"), "/data/App/a.md");
});

test("isAbsolutePath distinguishes roots from relative names", () => {
  assert.equal(isAbsolutePath("/data/app"), true);
  assert.equal(isAbsolutePath("C:\\dev"), true);
  assert.equal(isAbsolutePath("\\\\server\\share"), true);
  assert.equal(isAbsolutePath("src/a.ts"), false);
});
