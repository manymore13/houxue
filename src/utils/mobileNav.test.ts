import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createInitialMobileNavState,
  getNavStackDepth,
  mobileNavReducer,
  resolveMobileBack,
} from "./mobileNav.ts";

describe("mobileNav reducer & back priority", () => {
  it("pushes and pops Files directory stack cleanly", () => {
    let state = createInitialMobileNavState("files");
    state = mobileNavReducer(state, { type: "pushDir", dirPath: "/repo/docs" });
    state = mobileNavReducer(state, { type: "pushDir", dirPath: "/repo/docs/api" });
    // Duplicate push of same top dir is ignored
    state = mobileNavReducer(state, { type: "pushDir", dirPath: "/repo/docs/api" });
    assert.deepEqual(state.filesStack, ["/repo/docs", "/repo/docs/api"]);

    const back1 = resolveMobileBack(state, false);
    assert.equal(back1.kind, "pop-files");
    if (back1.kind === "pop-files") {
      assert.deepEqual(back1.nextState.filesStack, ["/repo/docs"]);
    }
  });

  it("pushes and pops Git route stack cleanly", () => {
    let state = createInitialMobileNavState("git");
    state = mobileNavReducer(state, {
      type: "pushGit",
      route: { screen: "commit", commitHash: "abc123" },
    });
    state = mobileNavReducer(state, {
      type: "pushGit",
      route: { screen: "commit-diff", commitHash: "abc123", filePath: "README.md" },
    });
    assert.equal(state.gitStack.length, 3);

    const back1 = resolveMobileBack(state, false);
    assert.equal(back1.kind, "pop-git");
    if (back1.kind === "pop-git") {
      assert.equal(back1.nextState.gitStack.length, 2);
      assert.equal(back1.nextState.gitStack[1].screen, "commit");
    }
  });

  it("enforces priority: sheet -> modal -> tab stack -> editor tab -> at-root", () => {
    let state = createInitialMobileNavState("git");
    state = mobileNavReducer(state, {
      type: "pushGit",
      route: { screen: "diff", filePath: "a.md" },
    });
    state = mobileNavReducer(state, { type: "openSheet", id: "commit" });

    // 1. Sheet closes first even when a modal is open
    const r1 = resolveMobileBack(state, true);
    assert.equal(r1.kind, "close-sheet");
    if (r1.kind === "close-sheet") {
      assert.equal(r1.sheetId, "commit");
      state = r1.nextState;
    }

    // 2. Modal closes next
    const r2 = resolveMobileBack(state, true);
    assert.equal(r2.kind, "close-modal");

    // 3. Git stack pops next
    const r3 = resolveMobileBack(state, false);
    assert.equal(r3.kind, "pop-git");
    if (r3.kind === "pop-git") state = r3.nextState;

    // 4. Non-editor tab switches back to editor
    const r4 = resolveMobileBack(state, false);
    assert.equal(r4.kind, "switch-to-editor");
    if (r4.kind === "switch-to-editor") state = r4.nextState;

    // 5. At root on editor tab
    const r5 = resolveMobileBack(state, false);
    assert.equal(r5.kind, "at-root");
    assert.equal(getNavStackDepth(state), 0);
  });
});
