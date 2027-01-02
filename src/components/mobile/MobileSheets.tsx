import { useMemo, useState } from "react";
import {
  Check,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Hash,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useT } from "../../i18n";
import { backend } from "../../services/backend";
import { usePlatform } from "../../hooks/usePlatform";
import { extractMarkdownOutline, useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { extractBaseName, useWorkspaceStore } from "../../stores/workspaceStore";
import { FileTypeIcon } from "../../utils/fileIcons";
import { triggerHaptic } from "../../utils/haptics";
import { requestOpenProject } from "../../utils/openProject";
import { MobileSheet } from "./MobileSheet";

export function MobileTabsSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const tabs = useEditorStore((s) => s.tabs);
  const activeTabPath = useEditorStore((s) => s.activeTabPath);
  const setActiveTab = useEditorStore((s) => s.setActiveTab);
  const closeTab = useEditorStore((s) => s.closeTab);
  const closeAllTabs = useEditorStore((s) => s.closeAllTabs);

  return (
    <MobileSheet
      open={open}
      onClose={onClose}
      title={t("mobile.editor.openTabsTitle", { count: tabs.length })}
      headerRight={
        tabs.length > 0 ? (
          <button
            type="button"
            onClick={() => {
              void closeAllTabs();
              onClose();
            }}
            className="m-pressable px-2.5 h-[32px] rounded-[8px] text-[12.5px] font-medium"
            style={{ color: "var(--m-danger)", backgroundColor: "var(--m-danger-soft)" }}
          >
            {t("tab.closeAll")}
          </button>
        ) : undefined
      }
    >
      <div className="p-3 space-y-1.5">
        {tabs.length === 0 ? (
          <div
            className="py-10 text-center text-[13.5px]"
            style={{ color: "var(--m-text-secondary)" }}
          >
            {t("mobile.editor.noOpenFile")}
          </div>
        ) : (
          tabs.map((tab) => {
            const active = tab.path === activeTabPath;
            return (
              <div
                key={tab.path}
                onClick={() => {
                  void setActiveTab(tab.path);
                  triggerHaptic("light");
                  onClose();
                }}
                className="m-pressable min-h-[50px] px-3 py-2 rounded-[12px] flex items-center gap-3 cursor-pointer"
                style={{
                  backgroundColor: active ? "var(--m-accent-soft)" : "var(--m-surface-subtle)",
                  border: active ? "1px solid var(--m-accent)" : "1px solid transparent",
                }}
              >
                <FileTypeIcon name={tab.name} size={18} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[14px] font-medium truncate">{tab.name}</span>
                    {tab.isDirty && (
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: "var(--m-accent)" }}
                      />
                    )}
                  </div>
                  <div
                    className="text-[11.5px] truncate mt-0.5"
                    style={{ color: "var(--m-text-secondary)" }}
                  >
                    {tab.relativePath}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void closeTab(tab.path);
                  }}
                  className="m-pressable w-[36px] h-[36px] rounded-full flex items-center justify-center shrink-0"
                  style={{ color: "var(--m-text-secondary)" }}
                  aria-label={t("tab.closeShort")}
                >
                  <X size={16} />
                </button>
              </div>
            );
          })
        )}
      </div>
    </MobileSheet>
  );
}

export function MobileOutlineSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const tabs = useEditorStore((s) => s.tabs);
  const activeTabPath = useEditorStore((s) => s.activeTabPath);
  const requestJumpToLine = useEditorStore((s) => s.requestJumpToLine);

  const activeTab = tabs.find((tab) => tab.path === activeTabPath);
  const isMd =
    activeTab &&
    (activeTab.name.toLowerCase().endsWith(".md") ||
      activeTab.name.toLowerCase().endsWith(".markdown"));
  const headings = useMemo(
    () => (isMd && activeTab ? extractMarkdownOutline(activeTab.content) : []),
    [isMd, activeTab],
  );

  return (
    <MobileSheet open={open} onClose={onClose} title={t("outline.title")}>
      <div className="p-3 space-y-1">
        {!isMd ? (
          <div
            className="py-10 text-center text-[13.5px]"
            style={{ color: "var(--m-text-secondary)" }}
          >
            {t("outline.emptyNonMd")}
          </div>
        ) : headings.length === 0 ? (
          <div
            className="py-10 text-center text-[13.5px]"
            style={{ color: "var(--m-text-secondary)" }}
          >
            {t("outline.emptyNoHeadings")}
          </div>
        ) : (
          headings.map((h, i) => (
            <button
              key={`${h.line}-${i}`}
              type="button"
              onClick={() => {
                if (activeTab) {
                  requestJumpToLine(activeTab.path, h.line);
                  triggerHaptic("light");
                }
                onClose();
              }}
              style={{
                paddingLeft: `${12 + (h.level - 1) * 14}px`,
                backgroundColor: "transparent",
              }}
              className="m-pressable w-full min-h-[44px] pr-3 rounded-[10px] text-left flex items-center gap-2 active:bg-black/5"
            >
              <Hash size={13} style={{ color: "var(--m-accent)" }} className="shrink-0" />
              <span className="text-[14px] truncate flex-1">{h.text}</span>
              <span
                className="text-[11px] font-mono shrink-0"
                style={{ color: "var(--m-text-secondary)" }}
              >
                L{h.line}
              </span>
            </button>
          ))
        )}
      </div>
    </MobileSheet>
  );
}

export function MobileBranchSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const branches = useGitStore((s) => s.branches);
  const currentBranch = useGitStore((s) => s.branch);
  const checkoutBranch = useGitStore((s) => s.checkoutBranch);
  const setGitNewBranchTarget = useUiStore((s) => s.setGitNewBranchTarget);
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? branches.filter((b) => b.name.toLowerCase().includes(q)) : branches;
  }, [branches, query]);

  const localBranches = filtered.filter((b) => !b.remote);
  const remoteBranches = filtered.filter((b) => b.remote);

  return (
    <MobileSheet
      open={open}
      onClose={onClose}
      title={t("mobile.git.branchesTitle")}
      headerRight={
        <button
          type="button"
          onClick={() => {
            onClose();
            setGitNewBranchTarget({ startPoint: "HEAD", label: currentBranch || "HEAD" });
          }}
          className="m-pressable h-[32px] px-2.5 rounded-[8px] text-[12.5px] font-medium inline-flex items-center gap-1"
          style={{ backgroundColor: "var(--m-accent)", color: "#FFFFFF" }}
        >
          <Plus size={14} />
          <span>{t("branch.newBranch")}</span>
        </button>
      }
    >
      <div className="p-3 space-y-3">
        <div
          className="h-[40px] px-3 rounded-[10px] flex items-center gap-2"
          style={{ backgroundColor: "var(--m-surface-subtle)" }}
        >
          <Search size={15} style={{ color: "var(--m-text-secondary)" }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("branch.searchPlaceholder")}
            className="flex-1 bg-transparent text-[14px] focus:outline-none"
            style={{ color: "var(--m-text)" }}
          />
        </div>

        {localBranches.length > 0 && (
          <div className="space-y-1">
            <div
              className="px-2 text-[11.5px] font-semibold uppercase tracking-wide"
              style={{ color: "var(--m-text-secondary)" }}
            >
              {t("branch.local")}
            </div>
            <div className="m-card divide-y" style={{ borderColor: "var(--m-border)" }}>
              {localBranches.map((b) => {
                const isCurrent = b.current || b.name === currentBranch;
                return (
                  <button
                    key={`local-${b.name}`}
                    type="button"
                    onClick={async () => {
                      if (rootPath && !isCurrent) {
                        await checkoutBranch(rootPath, b.name);
                        triggerHaptic("success");
                      }
                      onClose();
                    }}
                    className="m-pressable w-full min-h-[46px] px-3.5 flex items-center justify-between gap-2 text-left"
                    style={{ borderColor: "var(--m-border)" }}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <GitBranch
                        size={16}
                        style={{ color: isCurrent ? "var(--m-accent)" : "var(--m-text-secondary)" }}
                      />
                      <span className="text-[14px] font-medium truncate">{b.name}</span>
                    </span>
                    {isCurrent && <Check size={17} style={{ color: "var(--m-accent)" }} />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {remoteBranches.length > 0 && (
          <div className="space-y-1">
            <div
              className="px-2 text-[11.5px] font-semibold uppercase tracking-wide"
              style={{ color: "var(--m-text-secondary)" }}
            >
              {t("branch.remote")}
            </div>
            <div className="m-card divide-y" style={{ borderColor: "var(--m-border)" }}>
              {remoteBranches.map((b) => (
                <button
                  key={`remote-${b.name}`}
                  type="button"
                  onClick={async () => {
                    if (rootPath) {
                      await checkoutBranch(rootPath, b.name);
                      triggerHaptic("success");
                    }
                    onClose();
                  }}
                  className="m-pressable w-full min-h-[46px] px-3.5 flex items-center gap-2.5 text-left"
                  style={{ borderColor: "var(--m-border)" }}
                >
                  <GitBranch size={15} style={{ color: "var(--m-text-secondary)" }} />
                  <span className="text-[13.5px] truncate">{b.name}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {filtered.length === 0 && (
          <div
            className="py-8 text-center text-[13.5px]"
            style={{ color: "var(--m-text-secondary)" }}
          >
            {t("branch.empty")}
          </div>
        )}
      </div>
    </MobileSheet>
  );
}

export function MobileWorkspaceSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const platform = usePlatform();
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const recentWorkspaces = useWorkspaceStore((s) => s.recentWorkspaces);
  const removeRecentWorkspace = useWorkspaceStore((s) => s.removeRecentWorkspace);
  const setGitCloneModalOpen = useUiStore((s) => s.setGitCloneModalOpen);
  const setNewWorkspaceModalOpen = useUiStore((s) => s.setNewWorkspaceModalOpen);
  const setWorkspacePickerOpen = useUiStore((s) => s.setWorkspacePickerOpen);

  return (
    <MobileSheet open={open} onClose={onClose} title={t("mobile.workspace.switchTitle")}>
      <div className="p-3 space-y-3">
        {/* Quick workspace actions */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={async () => {
              onClose();
              if (platform.isMobile) {
                setWorkspacePickerOpen(true);
              } else {
                const chosen = await backend.pickFolder();
                if (chosen) await requestOpenProject(chosen);
              }
            }}
            className="m-pressable py-3 px-2 rounded-[12px] flex flex-col items-center gap-1.5 text-[12px] font-medium"
            style={{ backgroundColor: "var(--m-surface-subtle)" }}
          >
            <FolderOpen size={18} style={{ color: "var(--m-accent)" }} />
            <span className="truncate max-w-full">{t("mobile.files.openProject")}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              setGitCloneModalOpen(true);
            }}
            className="m-pressable py-3 px-2 rounded-[12px] flex flex-col items-center gap-1.5 text-[12px] font-medium"
            style={{ backgroundColor: "var(--m-surface-subtle)" }}
          >
            <FolderGit2 size={18} style={{ color: "var(--m-accent)" }} />
            <span className="truncate max-w-full">{t("mobile.files.cloneRepo")}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              setNewWorkspaceModalOpen(true);
            }}
            className="m-pressable py-3 px-2 rounded-[12px] flex flex-col items-center gap-1.5 text-[12px] font-medium"
            style={{ backgroundColor: "var(--m-surface-subtle)" }}
          >
            <FolderPlus size={18} style={{ color: "var(--m-accent)" }} />
            <span className="truncate max-w-full">{t("mobile.files.newWorkspace")}</span>
          </button>
        </div>

        {/* Recent projects */}
        <div className="space-y-1.5">
          <div
            className="px-1 text-[11.5px] font-semibold uppercase tracking-wide"
            style={{ color: "var(--m-text-secondary)" }}
          >
            {t("menu.file.recentProjects")}
          </div>
          {recentWorkspaces.length === 0 ? (
            <div
              className="py-6 text-center text-[13px]"
              style={{ color: "var(--m-text-secondary)" }}
            >
              {t("menu.file.noRecentProjects")}
            </div>
          ) : (
            <div className="m-card divide-y" style={{ borderColor: "var(--m-border)" }}>
              {recentWorkspaces.map((w) => {
                const isCurrent = !!rootPath && rootPath.toLowerCase() === w.toLowerCase();
                return (
                  <div
                    key={w}
                    onClick={async () => {
                      await requestOpenProject(w);
                      triggerHaptic("light");
                      onClose();
                    }}
                    className="m-pressable min-h-[52px] px-3.5 py-2 flex items-center justify-between gap-2 cursor-pointer"
                    style={{ borderColor: "var(--m-border)" }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[14px] font-medium truncate">
                          {extractBaseName(w)}
                        </span>
                        {isCurrent && (
                          <Check size={15} style={{ color: "var(--m-accent)" }} className="shrink-0" />
                        )}
                      </div>
                      <div
                        className="text-[11.5px] truncate mt-0.5"
                        style={{ color: "var(--m-text-secondary)" }}
                      >
                        {w}
                      </div>
                    </div>
                    {!isCurrent && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeRecentWorkspace(w);
                        }}
                        className="m-pressable w-[34px] h-[34px] rounded-full flex items-center justify-center shrink-0"
                        style={{ color: "var(--m-text-secondary)" }}
                        aria-label="Remove"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </MobileSheet>
  );
}

export function MobileNewNoteSheet({
  open,
  targetDir,
  onClose,
  onCreatedFile,
}: {
  open: boolean;
  targetDir: string;
  onClose: () => void;
  onCreatedFile: () => void;
}) {
  const t = useT();
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const projectName = useWorkspaceStore((s) => s.projectName);
  const refreshDir = useWorkspaceStore((s) => s.refreshDir);
  const openFile = useEditorStore((s) => s.openFile);
  const setMarkdownMode = useUiStore((s) => s.setMarkdownMode);
  const pushToast = useUiStore((s) => s.pushToast);

  const [kind, setKind] = useState<"note" | "file" | "folder">("note");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const dirLabel = useMemo(() => {
    if (!targetDir || targetDir === rootPath) return projectName || "/";
    return extractBaseName(targetDir);
  }, [targetDir, rootPath, projectName]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || !targetDir || busy) return;
    setBusy(true);
    try {
      const finalName =
        kind === "note" && !trimmed.toLowerCase().endsWith(".md") && !trimmed.toLowerCase().endsWith(".markdown")
          ? `${trimmed}.md`
          : trimmed;
      const createdPath = await backend.createEntry(targetDir, finalName, kind === "folder");
      if (kind === "note") {
        const heading = trimmed.replace(/\.(md|markdown)$/i, "");
        await backend.writeFile(createdPath, `# ${heading}\n\n`);
      }
      await refreshDir(targetDir);
      triggerHaptic("success");
      setName("");
      onClose();
      if (kind !== "folder" && rootPath) {
        if (kind === "note") setMarkdownMode("edit");
        await openFile(createdPath, rootPath);
        onCreatedFile();
      }
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <MobileSheet open={open} onClose={onClose} title={t("mobile.files.createTitle")}>
      <form onSubmit={(e) => void handleSubmit(e)} className="p-4 space-y-4">
        {/* Segmented type switcher */}
        <div
          className="h-[40px] p-1 rounded-[12px] grid grid-cols-3 gap-1"
          style={{ backgroundColor: "var(--m-surface-subtle)" }}
        >
          {(
            [
              { id: "note", label: t("mobile.files.typeNote") },
              { id: "file", label: t("mobile.files.typeFile") },
              { id: "folder", label: t("mobile.files.typeFolder") },
            ] as const
          ).map((opt) => {
            const active = kind === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setKind(opt.id);
                  triggerHaptic("light");
                }}
                className="m-pressable rounded-[9px] text-[13px] font-semibold"
                style={{
                  backgroundColor: active ? "var(--m-surface)" : "transparent",
                  color: active ? "var(--m-text)" : "var(--m-text-secondary)",
                  boxShadow: active ? "0 1px 2px rgba(0,0,0,0.08)" : "none",
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="space-y-1.5">
          <div className="text-[12px] px-0.5" style={{ color: "var(--m-text-secondary)" }}>
            {t("mobile.files.inFolder", { dir: dirLabel })}
          </div>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={
              kind === "note" ? "meeting-notes" : t("mobile.files.namePlaceholder")
            }
            className="w-full h-[46px] px-3.5 rounded-[12px] text-[15px] focus:outline-none"
            style={{
              backgroundColor: "var(--m-surface-subtle)",
              color: "var(--m-text)",
              border: "1px solid var(--m-border)",
            }}
          />
        </div>

        <button
          type="submit"
          disabled={!name.trim() || busy}
          className="m-pressable w-full h-[46px] rounded-[12px] text-[15px] font-semibold disabled:opacity-40"
          style={{ backgroundColor: "var(--m-accent)", color: "#FFFFFF" }}
        >
          {t("mobile.files.createBtn")}
        </button>
      </form>
    </MobileSheet>
  );
}
