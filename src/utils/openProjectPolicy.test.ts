import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveProjectOpenDecision } from "./openProjectPolicy.ts";

describe("resolveProjectOpenDecision", () => {
  it("returns noop when target matches current workspace (case-insensitive / slash normalized)", () => {
    assert.equal(
      resolveProjectOpenDecision({
        currentRootPath: "D:\\dev\\IDER",
        targetPath: "d:/dev/ider/",
        mode: "ask",
        isMobile: false,
      }),
      "noop",
    );
  });

  it("opens directly in this window when no workspace is currently open", () => {
    assert.equal(
      resolveProjectOpenDecision({
        currentRootPath: null,
        targetPath: "D:\\dev\\IDER",
        mode: "ask",
        isMobile: false,
      }),
      "this-window",
    );
  });

  it("opens directly in this window on mobile regardless of saved mode", () => {
    assert.equal(
      resolveProjectOpenDecision({
        currentRootPath: "/data/workspaces/a",
        targetPath: "/data/workspaces/b",
        mode: "new-window",
        isMobile: true,
      }),
      "this-window",
    );
  });

  it("asks on desktop when another workspace is open and mode is ask", () => {
    assert.equal(
      resolveProjectOpenDecision({
        currentRootPath: "D:\\dev\\A",
        targetPath: "D:\\dev\\B",
        mode: "ask",
        isMobile: false,
      }),
      "ask",
    );
  });

  it("honors this-window and new-window preferences on desktop", () => {
    assert.equal(
      resolveProjectOpenDecision({
        currentRootPath: "D:\\dev\\A",
        targetPath: "D:\\dev\\B",
        mode: "this-window",
        isMobile: false,
      }),
      "this-window",
    );

    assert.equal(
      resolveProjectOpenDecision({
        currentRootPath: "D:\\dev\\A",
        targetPath: "D:\\dev\\B",
        mode: "new-window",
        isMobile: false,
      }),
      "new-window",
    );
  });
});
