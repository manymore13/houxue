import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  GitBranch,
  RefreshCw,
  Tag,
  Upload,
  X,
} from "lucide-react";
import { useT } from "../../i18n";
import { backend } from "../../services/backend";
import type { CommitEntry, CommitFileEntry, GitPushPreview, GitPushTagMode } from "../../types/models";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { FileTypeIcon, gitStatusTextClass } from "../../utils/fileIcons";

const PUSH_TAGS_PREF_KEY = "houxue_git_push_tags_pref_v1";

interface PushTagsPref {
  enabled: boolean;
  scope: "current" | "all";
}

function loadPushTagsPref(): PushTagsPref {
  try {
    const raw = localStorage.getItem(PUSH_TAGS_PREF_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PushTagsPref>;
      return {
        enabled: Boolean(parsed.enabled),
        scope: parsed.scope === "all" ? "all" : "current",
      };
    }
  } catch {
    // ignore
  }
  return { enabled: false, scope: "current" };
}

function savePushTagsPref(pref: PushTagsPref) {
  try {
    localStorage.setItem(PUSH_TAGS_PREF_KEY, JSON.stringify(pref));
  } catch {
    // ignore
  }
}

function extractCommitTags(refs?: string): string[] {
  if (!refs) return [];
  const result: string[] = [];
  for (const part of refs.split(",")) {
    const trimmed = part.trim();
    if (trimmed.startsWith("tag: ")) {
      const name = trimmed.slice(5).trim();
      if (name) result.push(name);
    }
  }
  return result;
}

export function GitPushModal() {
  const t = useT();
  const open = useUiStore((s) => s.gitPushModalOpen);
  const setOpen = useUiStore((s) => s.setGitPushModalOpen);
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const pushWithOptions = useGitStore((s) => s.pushWithOptions);

  const [preview, setPreview] = useState<GitPushPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedCommit, setSelectedCommit] = useState<CommitEntry | null>(null);
  const [commitFiles, setCommitFiles] = useState<CommitFileEntry[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);

  const [tagPref, setTagPref] = useState<PushTagsPref>(loadPushTagsPref);
  const [pushing, setPushing] = useState(false);
  const [splitMenuOpen, setSplitMenuOpen] = useState(false);
  const splitMenuRef = useRef<HTMLDivElement>(null);

  const [remoteTagsStatus, setRemoteTagsStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [remoteTagsSet, setRemoteTagsSet] = useState<Set<string>>(() => new Set());
  const remoteTagsSeqRef = useRef(0);

  const loadRemoteTags = useCallback(
    async (remoteName: string) => {
      if (!rootPath || !remoteName) return;
      const seq = ++remoteTagsSeqRef.current;
      setRemoteTagsStatus("loading");
      try {
        const list = await backend.gitRemoteTags(rootPath, remoteName);
        if (seq !== remoteTagsSeqRef.current) return;
        setRemoteTagsSet(new Set(list));
        setRemoteTagsStatus("ready");
      } catch {
        if (seq !== remoteTagsSeqRef.current) return;
        setRemoteTagsStatus("error");
      }
    },
    [rootPath],
  );

  const loadCommitFiles = useCallback(
    async (commit: CommitEntry | null) => {
      if (!rootPath || !commit) {
        setCommitFiles([]);
        return;
      }
      setFilesLoading(true);
      try {
        const files = await backend.gitCommitFiles(rootPath, commit.hash);
        setCommitFiles(files);
      } catch {
        setCommitFiles([]);
      } finally {
        setFilesLoading(false);
      }
    },
    [rootPath],
  );

  const refreshPreview = useCallback(async () => {
    if (!rootPath) return;
    setLoading(true);
    setLoadError(null);
    remoteTagsSeqRef.current += 1;
    setRemoteTagsStatus("idle");
    setRemoteTagsSet(new Set());
    try {
      const data = await backend.gitPushPreview(rootPath);
      setPreview(data);
      const first = data.commits[0] ?? null;
      setSelectedCommit(first);
      if (first) {
        void loadCommitFiles(first);
      } else {
        setCommitFiles([]);
      }
    } catch (err) {
      setLoadError(String(err));
      setPreview(null);
      setSelectedCommit(null);
      setCommitFiles([]);
    } finally {
      setLoading(false);
    }
  }, [rootPath, loadCommitFiles]);

  useEffect(() => {
    if (open && rootPath) {
      setSplitMenuOpen(false);
      void refreshPreview();
    }
  }, [open, rootPath, refreshPreview]);

  useEffect(() => {
    if (!open || !rootPath || !preview?.hasRemote || !tagPref.enabled) return;
    const hasLocalCandidates = preview.allTags.length > 0 || preview.currentBranchTags.length > 0;
    if (!hasLocalCandidates) return;
    if (remoteTagsStatus === "idle") {
      void loadRemoteTags(preview.remote);
    }
  }, [open, rootPath, preview, tagPref.enabled, remoteTagsStatus, loadRemoteTags]);

  useEffect(() => {
    if (!splitMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (splitMenuRef.current && !splitMenuRef.current.contains(e.target as Node)) {
        setSplitMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [splitMenuOpen]);

  if (!open || !rootPath) return null;

  const updateTagPref = (next: PushTagsPref) => {
    setTagPref(next);
    savePushTagsPref(next);
  };

  const localCandidateTags = preview
    ? tagPref.scope === "all"
      ? preview.allTags
      : preview.currentBranchTags
    : [];

  const unpushedTags =
    remoteTagsStatus === "ready"
      ? localCandidateTags.filter((t) => !remoteTagsSet.has(t))
      : [];

  const hasPushableTags =
    tagPref.enabled &&
    (remoteTagsStatus === "ready"
      ? unpushedTags.length > 0
      : remoteTagsStatus === "error" && localCandidateTags.length > 0);

  const outgoingCount = preview?.commits.length ?? 0;
  const hasAnythingToPush =
    Boolean(preview?.hasRemote) &&
    (outgoingCount > 0 || !preview?.hasUpstream || hasPushableTags);

  const handlePush = async (force: boolean) => {
    if (!preview?.hasRemote || pushing) return;
    setSplitMenuOpen(false);
    setPushing(true);
    const mode: GitPushTagMode = tagPref.enabled ? tagPref.scope : "none";
    const ok = await pushWithOptions(rootPath, mode, force);
    setPushing(false);
    if (ok) {
      setOpen(false);
    }
  };

  const repoName = rootPath.replace(/\\/g, "/").split("/").filter(Boolean).pop() || "Repository";

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !pushing) setOpen(false);
      }}
      className="fixed inset-0 z-50 bg-black/25 flex items-center justify-center p-2 sm:p-4 select-none"
    >
      <div className="w-full sm:w-[760px] max-w-[96vw] sm:max-w-[94vw] h-[90dvh] sm:h-[460px] sm:max-h-[85vh] bg-[#F2F2F2] border border-[#A0A0A0] shadow-xl flex flex-col text-[12px] text-[#000000]">
        {/* 标题栏 */}
        <div className="h-[30px] px-3 border-b border-[#D1D1D1] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-1.5 font-semibold">
            <Upload size={13} className="text-[#389FD6]" strokeWidth={1.8} />
            <span>{t("modal.gitPush.title", { repo: repoName })}</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={loading || pushing}
              onClick={() => void refreshPreview()}
              className="w-5 h-5 flex items-center justify-center rounded-[2px] hover:bg-[#DFDFDF] text-[#595959]"
              title={t("modal.gitPush.refreshTitle")}
            >
              <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
            </button>
            <button
              type="button"
              disabled={pushing}
              onClick={() => setOpen(false)}
              className="w-5 h-5 flex items-center justify-center rounded-[2px] hover:bg-[#DFDFDF] text-[#595959]"
            >
              <X size={13} />
            </button>
          </div>
        </div>

        {/* 主体双栏（手机竖屏上下堆叠） */}
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row bg-white overflow-hidden">
          {/* 左栏：分支映射 + 待推送 Commits + 待推送 Tags */}
          <div className="w-full sm:w-[56%] h-[55%] sm:h-auto sm:min-w-[260px] border-b sm:border-b-0 sm:border-r border-[#D1D1D1] flex flex-col min-h-0">
            {/* 分支映射头 */}
            <div className="px-2.5 py-2 bg-[#F7F7F7] border-b border-[#E0E0E0] shrink-0">
              {loading && !preview ? (
                <div className="text-[#6E6E6E]">{t("modal.gitPush.loadingPreview")}</div>
              ) : loadError ? (
                <div className="text-[#C7222D] truncate" title={loadError}>
                  {loadError}
                </div>
              ) : preview ? (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <GitBranch size={13} className="text-[#4083C9] shrink-0" />
                  <span className="font-semibold text-[#000000]">{preview.branch}</span>
                  <ArrowRight size={12} className="text-[#6E6E6E] shrink-0" />
                  {preview.hasRemote ? (
                    <>
                      <span className="font-mono text-[11.5px] text-[#0032A0]">
                        {preview.remote}/{preview.remoteBranch}
                      </span>
                      {!preview.hasUpstream && (
                        <span className="px-1 py-[0.5px] rounded-[2px] bg-[#E6F4EA] text-[#1E7E34] border border-[#A8D5B5] text-[10px]">
                          {t("modal.gitPush.newUpstream")}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[#B45309]">
                      <AlertTriangle size={12} />
                      {t("modal.gitPush.noRemote")}
                    </span>
                  )}
                  <span className="ml-auto text-[11px] text-[#6E6E6E]">
                    {t("modal.gitPush.commitCount", { count: outgoingCount })}
                  </span>
                </div>
              ) : null}
            </div>

            {/* 待推送 Commits 列表 */}
            <div className="flex-1 min-h-0 overflow-y-auto py-1">
              {!loading && preview && preview.commits.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center px-4 text-center text-[#787878]">
                  <p className="text-[12px]">{t("modal.gitPush.noOutgoing")}</p>
                  <p className="text-[11px] mt-1">
                    {tagPref.enabled && remoteTagsStatus === "loading"
                      ? t("modal.gitPush.checkingRemoteTags", { remote: preview.remote || "remote" })
                      : tagPref.enabled && unpushedTags.length > 0
                        ? t("modal.gitPush.willPushTags", {
                            count: unpushedTags.length,
                            remote: preview.remote || "remote",
                          })
                        : t("modal.gitPush.upToDate")}
                  </p>
                </div>
              ) : (
                preview?.commits.map((c) => {
                  const active = selectedCommit?.hash === c.hash;
                  const commitTags = extractCommitTags(c.refs);
                  return (
                    <div
                      key={c.hash}
                      onClick={() => {
                        setSelectedCommit(c);
                        void loadCommitFiles(c);
                      }}
                      className={`idea-tree-row px-2.5 py-1 flex items-center gap-2 cursor-pointer text-[12px] ${
                        active ? "selected" : "hover:bg-[#EDF5FC]"
                      }`}
                    >
                      <span className="font-mono text-[11px] text-[#6E6E6E] shrink-0">
                        {c.shortHash}
                      </span>
                      <span className="truncate flex-1">{c.message}</span>
                      {commitTags.length > 0 && (
                        <span className="flex items-center gap-1 shrink-0">
                          {commitTags.map((tagName) => (
                            <span
                              key={tagName}
                              className="inline-flex items-center gap-0.5 px-1 py-[0.5px] rounded-[2px] bg-[#FEF3C7] text-[#92400E] border border-[#E7C675] font-mono text-[10px]"
                              title={`Tag: ${tagName}`}
                            >
                              <Tag size={9} />
                              {tagName}
                            </span>
                          ))}
                        </span>
                      )}
                      <span className="text-[11px] text-[#787878] shrink-0 max-w-[90px] truncate">
                        {c.author}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            {/* 待推送 Tags 预览区（仅在勾选 Push tags 时展示未推送到远端的新 Tag） */}
            {tagPref.enabled && preview && (
              <div className="border-t border-[#E0E0E0] bg-[#FAFAFA] px-2.5 py-2 shrink-0 max-h-[108px] overflow-y-auto">
                <div className="flex items-center gap-1.5 text-[11px] text-[#595959] mb-1.5">
                  <Tag size={11} className="text-[#92400E]" />
                  <span>
                    {t("modal.gitPush.tagsToPush", {
                      scope: `${
                        tagPref.scope === "all"
                          ? t("modal.gitPush.scopeAll")
                          : t("modal.gitPush.scopeCurrent")
                      }${remoteTagsStatus === "ready" ? ` · ${unpushedTags.length}` : ""}`,
                    })}
                  </span>
                </div>
                {localCandidateTags.length === 0 ? (
                  <div className="text-[11px] text-[#787878]">
                    {tagPref.scope === "current"
                      ? t("modal.gitPush.noLocalTagsCurrent")
                      : t("modal.gitPush.noLocalTagsAll")}
                  </div>
                ) : !preview.hasRemote ? (
                  <div className="text-[11px] text-[#787878]">{t("modal.gitPush.noRemote")}</div>
                ) : remoteTagsStatus === "loading" || remoteTagsStatus === "idle" ? (
                  <div className="text-[11px] text-[#787878]">
                    {t("modal.gitPush.checkingRemoteTags", { remote: preview.remote })}
                  </div>
                ) : remoteTagsStatus === "error" ? (
                  <div className="text-[11px] text-[#787878]">
                    {t("modal.gitPush.remoteTagsError", { remote: preview.remote })}
                  </div>
                ) : unpushedTags.length === 0 ? (
                  <div className="text-[11px] text-[#787878]">
                    {t("modal.gitPush.allTagsPushed", { remote: preview.remote })}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {unpushedTags.map((tg) => (
                      <span
                        key={tg}
                        className="px-1.5 py-[0.5px] rounded-[2px] bg-[#FEF3C7] text-[#92400E] border border-[#E7C675] font-mono text-[10.5px]"
                      >
                        {tg}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 右栏：选中 Commit 的变更文件列表 */}
          <div className="flex-1 min-w-0 flex flex-col min-h-0">
            <div className="px-2.5 py-2 bg-[#F7F7F7] border-b border-[#E0E0E0] flex items-center justify-between shrink-0 text-[11.5px]">
              <span className="font-medium text-[#333333] truncate">
                {selectedCommit
                  ? t("modal.gitPush.changedFilesHash", { hash: selectedCommit.shortHash })
                  : t("modal.gitPush.changedFiles")}
              </span>
              {selectedCommit && (
                <span className="text-[11px] text-[#6E6E6E] shrink-0">
                  {commitFiles.length === 1
                    ? t("git.changes.fileOne", { count: commitFiles.length })
                    : t("git.changes.filesCount", { count: commitFiles.length })}
                </span>
              )}
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto py-1">
              {!selectedCommit ? (
                <div className="h-full flex items-center justify-center text-[#787878] text-[11.5px] px-4 text-center">
                  {t("modal.gitPush.selectCommitHint")}
                </div>
              ) : filesLoading ? (
                <div className="p-3 text-[#787878] text-[11.5px]">{t("modal.gitPush.loadingFiles")}</div>
              ) : commitFiles.length === 0 ? (
                <div className="p-3 text-[#787878] text-[11.5px]">{t("modal.gitPush.noChangedFiles")}</div>
              ) : (
                commitFiles.map((f) => (
                  <div
                    key={f.path}
                    title={f.path}
                    className="h-[22px] px-2.5 flex items-center gap-1.5 text-[12px] hover:bg-[#EDF5FC]"
                  >
                    <FileTypeIcon name={f.name} size={14} />
                    <span className={`truncate ${gitStatusTextClass(f.status)}`}>{f.name}</span>
                    {f.dir && (
                      <span className="text-[11px] text-[#787878] truncate ml-1">{f.dir}</span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* 底部控制栏（仿 IDEA Push Commits） */}
        <div className="px-3 py-2 bg-[#F2F2F2] border-t border-[#D1D1D1] flex items-center justify-between gap-3 shrink-0">
          {/* 左侧：Push tags 选项 */}
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-[12px]">
              <input
                type="checkbox"
                checked={tagPref.enabled}
                onChange={(e) => updateTagPref({ ...tagPref, enabled: e.target.checked })}
                className="accent-[#3672B8]"
              />
              <span>{t("modal.gitPush.pushTags")}</span>
            </label>
            <select
              value={tagPref.scope}
              disabled={!tagPref.enabled}
              onChange={(e) =>
                updateTagPref({
                  ...tagPref,
                  scope: e.target.value === "all" ? "all" : "current",
                })
              }
              className="h-[22px] px-1.5 bg-white border border-[#C4C4C4] rounded-[2px] text-[11.5px] text-[#000000] disabled:opacity-50 focus:outline-none focus:border-[#4F9EE3]"
            >
              <option value="current">{t("modal.gitPush.scopeCurrent")}</option>
              <option value="all">{t("modal.gitPush.scopeAll")}</option>
            </select>
          </div>

          {/* 右侧：Cancel + Push / Force Push Split Button */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pushing}
              onClick={() => setOpen(false)}
              className="px-3 py-1 idea-btn-default"
            >
              {t("common.cancel")}
            </button>

            <div ref={splitMenuRef} className="relative inline-flex">
              <button
                type="button"
                disabled={pushing || loading || !hasAnythingToPush}
                onClick={() => void handlePush(false)}
                className="px-3 py-1 idea-btn-primary rounded-r-none disabled:opacity-50"
              >
                {pushing ? t("modal.gitPush.pushing") : t("modal.gitPush.push")}
              </button>
              <button
                type="button"
                disabled={pushing || loading || !preview?.hasRemote}
                onClick={() => setSplitMenuOpen((v) => !v)}
                className="px-1.5 py-1 idea-btn-primary rounded-l-none border-l border-white/25 disabled:opacity-50 flex items-center"
                title={t("modal.gitPush.moreActions")}
              >
                <ChevronDown size={12} />
              </button>

              {splitMenuOpen && (
                <div className="absolute right-0 bottom-full mb-1 w-[210px] bg-white border border-[#A0A0A0] shadow-lg py-1 z-20">
                  <button
                    type="button"
                    onClick={() => void handlePush(false)}
                    className="w-full px-3 py-1.5 text-left text-[12px] hover:bg-[#2675BF] hover:text-white flex items-center justify-between"
                  >
                    <span>{t("modal.gitPush.push")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handlePush(true)}
                    className="w-full px-3 py-1.5 text-left text-[12px] hover:bg-[#2675BF] hover:text-white flex items-center justify-between"
                  >
                    <span>{t("modal.gitPush.forcePush")}</span>
                    <span className="text-[10px] opacity-75">--force-with-lease</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
