import type { MobilePane } from "../types/models";

export type MobileGitRoute =
  | { screen: "root" }
  | { screen: "diff"; filePath: string }
  | { screen: "commit"; commitHash: string }
  | { screen: "commit-diff"; commitHash: string; filePath: string };

export interface MobileNavState {
  activePane: MobilePane;
  /** Directory path stack inside Files tab (empty = workspace root). */
  filesStack: string[];
  /** Route stack inside Git tab (always starts with { screen: "root" }). */
  gitStack: MobileGitRoute[];
  /** Open overlay sheet IDs (LIFO). */
  sheetStack: string[];
}

export function createInitialMobileNavState(activePane: MobilePane = "editor"): MobileNavState {
  return {
    activePane,
    filesStack: [],
    gitStack: [{ screen: "root" }],
    sheetStack: [],
  };
}

export type MobileNavAction =
  | { type: "setPane"; pane: MobilePane }
  | { type: "pushDir"; dirPath: string }
  | { type: "setFilesStack"; stack: string[] }
  | { type: "popDir" }
  | { type: "pushGit"; route: MobileGitRoute }
  | { type: "popGit" }
  | { type: "resetGit" }
  | { type: "openSheet"; id: string }
  | { type: "closeSheet"; id?: string }
  | { type: "resetWorkspace" };

export function mobileNavReducer(state: MobileNavState, action: MobileNavAction): MobileNavState {
  switch (action.type) {
    case "setPane":
      return { ...state, activePane: action.pane };

    case "pushDir": {
      const top = state.filesStack[state.filesStack.length - 1];
      if (top === action.dirPath) return state;
      return { ...state, filesStack: [...state.filesStack, action.dirPath] };
    }

    case "setFilesStack":
      return { ...state, filesStack: action.stack };

    case "popDir":
      if (state.filesStack.length === 0) return state;
      return { ...state, filesStack: state.filesStack.slice(0, -1) };

    case "pushGit": {
      const top = state.gitStack[state.gitStack.length - 1];
      if (
        top &&
        top.screen === action.route.screen &&
        JSON.stringify(top) === JSON.stringify(action.route)
      ) {
        return state;
      }
      return { ...state, gitStack: [...state.gitStack, action.route] };
    }

    case "popGit":
      if (state.gitStack.length <= 1) return state;
      return { ...state, gitStack: state.gitStack.slice(0, -1) };

    case "resetGit":
      return { ...state, gitStack: [{ screen: "root" }] };

    case "openSheet":
      return {
        ...state,
        sheetStack: [...state.sheetStack.filter((s) => s !== action.id), action.id],
      };

    case "closeSheet":
      if (state.sheetStack.length === 0) return state;
      if (!action.id) {
        return { ...state, sheetStack: state.sheetStack.slice(0, -1) };
      }
      return { ...state, sheetStack: state.sheetStack.filter((s) => s !== action.id) };

    case "resetWorkspace":
      return {
        ...state,
        filesStack: [],
        gitStack: [{ screen: "root" }],
      };

    default:
      return state;
  }
}

export type BackResolution =
  | { kind: "close-sheet"; sheetId: string; nextState: MobileNavState }
  | { kind: "close-modal" }
  | { kind: "pop-files"; nextState: MobileNavState }
  | { kind: "pop-git"; nextState: MobileNavState }
  | { kind: "switch-to-editor"; nextState: MobileNavState }
  | { kind: "at-root" };

/**
 * Pure priority resolver for Android back button / edge-swipe back:
 * 1. Close topmost Bottom Sheet
 * 2. Close global Modal (if any open)
 * 3. Pop current tab's navigation stack (Files dir stack or Git route stack)
 * 4. Switch back to Editor tab (if currently on another tab)
 * 5. Signal at-root (caller handles double-back-to-exit toast)
 */
export function resolveMobileBack(
  state: MobileNavState,
  hasOpenModal: boolean,
): BackResolution {
  if (state.sheetStack.length > 0) {
    const sheetId = state.sheetStack[state.sheetStack.length - 1];
    return {
      kind: "close-sheet",
      sheetId,
      nextState: mobileNavReducer(state, { type: "closeSheet", id: sheetId }),
    };
  }

  if (hasOpenModal) {
    return { kind: "close-modal" };
  }

  if (state.activePane === "files" && state.filesStack.length > 0) {
    return {
      kind: "pop-files",
      nextState: mobileNavReducer(state, { type: "popDir" }),
    };
  }

  if (state.activePane === "git" && state.gitStack.length > 1) {
    return {
      kind: "pop-git",
      nextState: mobileNavReducer(state, { type: "popGit" }),
    };
  }

  if (state.activePane !== "editor") {
    return {
      kind: "switch-to-editor",
      nextState: mobileNavReducer(state, { type: "setPane", pane: "editor" }),
    };
  }

  return { kind: "at-root" };
}

export function getNavStackDepth(state: MobileNavState): number {
  return (
    state.sheetStack.length +
    state.filesStack.length +
    Math.max(0, state.gitStack.length - 1) +
    (state.activePane !== "editor" ? 1 : 0)
  );
}
