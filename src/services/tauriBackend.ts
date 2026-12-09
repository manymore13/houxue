import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import type { BackendAdapter } from "./backend";
import type {
  BranchInfo,
  CommitEntry,
  CommitFileEntry,
  FileContentPayload,
  FileNode,
  FsChangedEvent,
  GitCredentialSummary,
  GitDiffPayload,
  GitIdentity,
  GitPushPreview,
  GitStatusPayload,
  LargeFileInfo,
  LargeFileLinesPayload,
  LargeFileSearchResult,
  PlatformInfo,
  QuickOpenSearchResult,
  SearchResponse,
  SessionState,
  UpdateCheckResult,
  UpdateProgressEvent,
} from "../types/models";

function joinLocalPath(baseFile: string, rel: string): string {
  const isWindowsPath =
    /^[a-zA-Z]:[\\/]/.test(baseFile) || baseFile.startsWith("\\\\") || baseFile.includes("\\");
  if (isWindowsPath) {
    const cleanRel = rel.replace(/\//g, "\\");
    if (/^[a-zA-Z]:[\\/]/.test(cleanRel) || cleanRel.startsWith("\\\\")) {
      return cleanRel;
    }
    const normalizedBase = baseFile.replace(/\//g, "\\");
    const lastSlash = normalizedBase.lastIndexOf("\\");
    const dir = lastSlash >= 0 ? normalizedBase.slice(0, lastSlash) : normalizedBase;
    const parts = dir.split("\\");
    for (const seg of cleanRel.split("\\")) {
      if (!seg || seg === ".") continue;
      if (seg === "..") {
        if (parts.length > 1) parts.pop();
      } else {
        parts.push(seg);
      }
    }
    return parts.join("\\");
  }

  const cleanRel = rel.replace(/\\/g, "/");
  if (cleanRel.startsWith("/")) {
    return cleanRel;
  }
  const normalizedBase = baseFile.replace(/\\/g, "/");
  const lastSlash = normalizedBase.lastIndexOf("/");
  const dir = lastSlash >= 0 ? normalizedBase.slice(0, lastSlash) : "";
  const isAbs = dir.startsWith("/");
  const parts = dir.split("/").filter(Boolean);
  for (const seg of cleanRel.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (parts.length > 0) parts.pop();
    } else {
      parts.push(seg);
    }
  }
  return (isAbs ? "/" : "") + parts.join("/");
}

export const tauriBackend: BackendAdapter = {
  isTauri: true,

  async getPlatformInfo() {
    return invoke<PlatformInfo>("get_platform_info");
  },

  async pickFolder() {
    const res = await open({ directory: true, multiple: false, title: "打开本地目录" });
    return typeof res === "string" ? res : null;
  },

  async saveFileDialog(defaultName, filterName, extensions) {
    const res = await save({
      defaultPath: defaultName,
      filters:
        filterName && extensions && extensions.length > 0
          ? [{ name: filterName, extensions }]
          : undefined,
    });
    return typeof res === "string" ? res : null;
  },

  async watchWorkspace(root) {
    await invoke("watch_workspace", { root });
  },

  async unwatchWorkspace() {
    await invoke("unwatch_workspace");
  },

  async readDir(path, root) {
    return invoke<FileNode[]>("read_dir", { path, root });
  },

  async readFile(path) {
    return invoke<FileContentPayload>("read_file", { path });
  },

  async writeFile(path, content) {
    await invoke("write_file", { path, content });
  },

  async savePastedImage(docPath, base64Png) {
    return invoke<string>("save_pasted_image", { docPath, base64Png });
  },

  async createEntry(parentDir, name, isDir) {
    return invoke<string>("create_entry", { parentDir, name, isDir });
  },

  async renameEntry(oldPath, newName) {
    return invoke<string>("rename_entry", { oldPath, newName });
  },

  async trashEntry(path) {
    await invoke("trash_entry", { path });
  },

  async pathKind(path) {
    return invoke<"file" | "dir" | "missing">("path_kind", { path });
  },

  async revealInExplorer(path) {
    await invoke("reveal_in_explorer", { path });
  },

  async startPreviewServer(root, filePath) {
    return invoke<string>("start_preview_server", { root, filePath });
  },

  async stopPreviewServer() {
    await invoke("stop_preview_server");
  },

  async openExternalUrl(url) {
    await invoke("open_external_url", { url });
  },

  resolveAssetUrl(docPath, relSrc) {
    if (/^(https?:|data:|asset:|https?:\/\/asset\.localhost)/i.test(relSrc)) {
      return relSrc;
    }
    const decodedRel = decodeURIComponent(relSrc);
    const fullPath = joinLocalPath(docPath, decodedRel);
    return convertFileSrc(fullPath);
  },

  async largeFileOpen(path) {
    return invoke<LargeFileInfo>("large_file_open", { path });
  },

  async largeFileInfo(path) {
    return invoke<LargeFileInfo>("large_file_info", { path });
  },

  async largeFileReadLines(path, startLine, count) {
    return invoke<LargeFileLinesPayload>("large_file_read_lines", {
      path,
      startLine,
      count,
    });
  },

  async largeFileSearch(path, query, caseSensitive, regex, startLine, maxMatches) {
    return invoke<LargeFileSearchResult>("large_file_search", {
      path,
      query,
      caseSensitive,
      regex,
      startLine,
      maxMatches: maxMatches ?? 200,
    });
  },

  async largeFileClose(path) {
    await invoke("large_file_close", { path });
  },

  async listWorkspaceFiles(root) {
    return invoke<string[]>("list_workspace_files", { root });
  },

  async refreshWorkspaceIndex(root) {
    return invoke<number>("refresh_workspace_index", { root });
  },

  async searchWorkspaceFiles(root, query, limit, recentFiles) {
    return invoke<QuickOpenSearchResult>("search_workspace_files", {
      root,
      query,
      limit: limit ?? 50,
      recentFiles: recentFiles ?? [],
    });
  },

  async searchInFiles(root, query, caseSensitive, regex, options) {
    return invoke<SearchResponse>("search_in_files", {
      root,
      query,
      caseSensitive,
      regex,
      wholeWord: options?.wholeWord ?? false,
      fileMask: options?.fileMask ?? null,
      includeLargeFiles: options?.includeLargeFiles ?? false,
    });
  },

  async gitInit(root) {
    await invoke("git_init", { root });
  },

  async gitStatus(root) {
    return invoke<GitStatusPayload>("git_status", { root });
  },

  async gitDiffContent(root, relPath, staged, commitHash) {
    return invoke<GitDiffPayload>("git_diff_content", {
      root,
      relPath,
      staged,
      commitHash: commitHash ?? null,
    });
  },

  async gitStage(root, paths) {
    await invoke("git_stage", { root, paths });
  },

  async gitUnstage(root, paths) {
    await invoke("git_unstage", { root, paths });
  },

  async gitRollback(root, paths, untrackedPaths) {
    await invoke("git_rollback", { root, paths, untrackedPaths });
  },

  async gitCommit(root, message, amend) {
    return invoke<string>("git_commit", { root, message, amend });
  },

  async gitLastCommitMessage(root) {
    return invoke<string>("git_last_commit_message", { root });
  },

  async gitLog(root, skip, limit, filter, branch) {
    return invoke<CommitEntry[]>("git_log", {
      root,
      skip,
      limit,
      filter: filter ?? null,
      branch: branch ?? null,
    });
  },

  async gitCommitFiles(root, hash) {
    return invoke<CommitFileEntry[]>("git_commit_files", { root, hash });
  },

  async gitCommitBranches(root, hash) {
    return invoke<string[]>("git_commit_branches", { root, hash });
  },

  async gitBranches(root) {
    return invoke<BranchInfo[]>("git_branches", { root });
  },

  async gitTags(root) {
    return invoke<string[]>("git_tags", { root });
  },

  async gitCheckout(root, branch) {
    await invoke("git_checkout", { root, branch });
  },

  async gitCreateBranch(root, name) {
    await invoke("git_create_branch", { root, name });
  },

  async gitRemoteOp(root, op) {
    return invoke<string>("git_remote_op", { root, op });
  },

  async gitCreateTag(root, name, target, message, force = false) {
    await invoke("git_create_tag", {
      root,
      name,
      target: target ?? null,
      message: message ?? null,
      force,
    });
  },

  async gitDeleteTag(root, name, deleteRemote = false, remote) {
    await invoke("git_delete_tag", {
      root,
      name,
      deleteRemote,
      remote: remote ?? null,
    });
  },

  async gitPushTag(root, name, remote) {
    return invoke<string>("git_push_tag", {
      root,
      name,
      remote: remote ?? null,
    });
  },

  async gitPushPreview(root) {
    return invoke<GitPushPreview>("git_push_preview", { root });
  },

  async gitPush(root, pushTags, force) {
    return invoke<string>("git_push", { root, pushTags, force });
  },

  async gitClone(url, targetDir, branch) {
    return invoke<string>("git_clone", {
      url,
      targetDir,
      branch: branch ?? null,
    });
  },

  async listGitCredentials() {
    return invoke<GitCredentialSummary[]>("list_git_credentials");
  },

  async saveGitCredential(host, username, token) {
    return invoke<GitCredentialSummary>("save_git_credential", {
      host,
      username,
      token,
    });
  },

  async deleteGitCredential(host) {
    await invoke("delete_git_credential", { host });
  },

  async getGitIdentity() {
    return invoke<GitIdentity | null>("get_git_identity");
  },

  async saveGitIdentity(name, email) {
    return invoke<GitIdentity>("save_git_identity", { name, email });
  },

  async ptySpawn(shell, cwd, cols, rows) {
    return invoke<string>("pty_spawn", { shell, cwd, cols, rows });
  },

  async ptyWrite(ptyId, data) {
    await invoke("pty_write", { ptyId, data });
  },

  async ptyResize(ptyId, cols, rows) {
    await invoke("pty_resize", { ptyId, cols, rows });
  },

  async ptyKill(ptyId) {
    await invoke("pty_kill", { ptyId });
  },

  async onPtyOutput(ptyId, cb) {
    return listen<string>(`pty:output:${ptyId}`, (e) => cb(e.payload));
  },

  async onPtyExit(ptyId, cb) {
    return listen<number>(`pty:exit:${ptyId}`, (e) => cb(e.payload));
  },

  async onFsChanged(cb) {
    return listen<FsChangedEvent>("fs:changed", (e) => cb(e.payload));
  },

  async onGitDirty(cb) {
    return listen("git:dirty", () => cb());
  },

  async loadSession() {
    return invoke<SessionState | null>("load_session");
  },

  async saveSession(state) {
    await invoke("save_session", { state });
  },

  async updaterCheck(mirrorPrefix) {
    return invoke<UpdateCheckResult>("updater_check", {
      mirrorPrefix: mirrorPrefix ?? null,
    });
  },

  async updaterInstall() {
    await invoke("updater_install");
  },

  async onUpdaterProgress(cb) {
    return listen<UpdateProgressEvent>("updater:progress", (e) => cb(e.payload));
  },

  async onUpdaterFinished(cb) {
    return listen("updater:finished", () => cb());
  },

  async windowMinimize() {
    await getCurrentWindow().minimize();
  },

  async windowToggleMaximize() {
    await getCurrentWindow().toggleMaximize();
  },

  async windowClose() {
    await getCurrentWindow().close();
  },

  async windowIsMaximized() {
    return getCurrentWindow().isMaximized();
  },
};
