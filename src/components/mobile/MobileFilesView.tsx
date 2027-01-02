import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FilePlus,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  MoreVertical,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import type { FileNode } from "../../types/models";
import { useT } from "../../i18n";
import { backend } from "../../services/backend";
import { usePlatform } from "../../hooks/usePlatform";
import { openContextMenu } from "../../stores/contextMenuStore";
import { useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { FileTypeIcon, isIgnoredDirName } from "../../utils/fileIcons";
import { triggerHaptic } from "../../utils/haptics";
import { basename, joinPath, relativeTo } from "../../utils/pathUtils";
import { requestOpenProject } from "../../utils/openProject";

const PINNED_STORAGE_KEY = "houxue.mobile.pinnedFiles.v1";

function loadPinnedFiles(): string[] {
  try {
    const raw = window.localStorage.getItem(PINNED_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function savePinnedFiles(paths: string[]): void {
  try {
    window.localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(paths.slice(0, 20)));
  } catch {
    // ignore
  }
}

interface MobileFilesViewProps {
  filesStack: string[];
  onPushDir: (dirPath: string) => void;
  onSetFilesStack: (stack: string[]) => void;
  onOpenEditor: () => void;
  onOpenWorkspaceSheet: () => void;
  onOpenNewNoteSheet: () => void;
  orientation: "portrait" | "landscape";
}

export function MobileFilesView({
  filesStack,
  onPushDir,
  onSetFilesStack,
  onOpenEditor,
  onOpenWorkspaceSheet,
  onOpenNewNoteSheet,
  orientation,
}: MobileFilesViewProps) {
  const t = useT();
  const platform = usePlatform();
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const projectName = useWorkspaceStore((s) => s.projectName);
  const dirChildren = useWorkspaceStore((s) => s.dirChildren);
  const refreshDir = useWorkspaceStore((s) => s.refreshDir);
  const expandDir = useWorkspaceStore((s) => s.expandDir);

  const tabs = useEditorStore((s) => s.tabs);
  const activeTabPath = useEditorStore((s) => s.activeTabPath);
  const openFile = useEditorStore((s) => s.openFile);

  const staged = useGitStore((s) => s.staged);
  const unstaged = useGitStore((s) => s.unstaged);

  const setGlobalSearchVisible = useUiStore((s) => s.setGlobalSearchVisible);
  const setSettingsModalTab = useUiStore((s) => s.setSettingsModalTab);
  const setGitCloneModalOpen = useUiStore((s) => s.setGitCloneModalOpen);
  const setNewWorkspaceModalOpen = useUiStore((s) => s.setNewWorkspaceModalOpen);
  const setWorkspacePickerOpen = useUiStore((s) => s.setWorkspacePickerOpen);
  const pushToast = useUiStore((s) => s.pushToast);

  const [filterText, setFilterText] = useState("");
  const [searchResults, setSearchResults] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [pinnedPaths, setPinnedPaths] = useState<string[]>(loadPinnedFiles);
  const [refreshing, setRefreshing] = useState(false);
  const [pullY, setPullY] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pullStartY = useRef<number | null>(null);

  const currentDir =
    filesStack.length > 0 ? filesStack[filesStack.length - 1] : rootPath;

  // Ensure current directory is loaded whenever we drill in
  useEffect(() => {
    if (!currentDir) return;
    if (!dirChildren[currentDir]) {
      void expandDir(currentDir);
    }
  }, [currentDir, dirChildren, expandDir]);

  // Full-workspace fuzzy filename search when query is non-empty
  useEffect(() => {
    const q = filterText.trim();
    if (!q || !rootPath) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const recent = tabs.map((tab) => tab.relativePath).filter(Boolean);
        const res = await backend.searchWorkspaceFiles(rootPath, q, 40, recent);
        if (!cancelled) {
          setSearchResults(res.items.map((it) => it.relativePath));
        }
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 100);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [filterText, rootPath, tabs]);

  const statusByRel = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of staged) map.set(f.path.replace(/\\/g, "/"), f.status);
    for (const f of unstaged) {
      map.set(f.path.replace(/\\/g, "/"), f.untracked ? "U" : f.status);
    }
    return map;
  }, [staged, unstaged]);

  const togglePin = (path: string) => {
    setPinnedPaths((prev) => {
      const exists = prev.includes(path);
      const next = exists ? prev.filter((p) => p !== path) : [path, ...prev];
      savePinnedFiles(next);
      return next;
    });
    triggerHaptic("light");
  };

  const currentEntries = useMemo(() => {
    if (!currentDir) return [];
    const list = dirChildren[currentDir] ?? [];
    const q = filterText.trim().toLowerCase();
    return list.filter((node) => {
      if (!showHidden && node.name.startsWith(".") && !q) return false;
      if (q && !node.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [currentDir, dirChildren, filterText, showHidden]);

  const workspacePinned = useMemo(() => {
    if (!rootPath) return [];
    return pinnedPaths.filter((p) => relativeTo(rootPath, p) !== null);
  }, [pinnedPaths, rootPath]);

  const breadcrumbs = useMemo(() => {
    if (!rootPath || !currentDir) return [];
    const rel = relativeTo(rootPath, currentDir);
    if (!rel) return [{ label: projectName, path: rootPath, stack: [] as string[] }];
    const parts = rel.split("/").filter(Boolean);
    const items: Array<{ label: string; path: string; stack: string[] }> = [
      { label: projectName, path: rootPath, stack: [] },
    ];
    let acc = rootPath;
    const accStack: string[] = [];
    for (const part of parts) {
      acc = joinPath(acc, part);
      accStack.push(acc);
      items.push({ label: part, path: acc, stack: [...accStack] });
    }
    return items;
  }, [rootPath, currentDir, projectName]);

  const handleOpenFile = (filePath: string) => {
    void openFile(filePath, rootPath);
    triggerHaptic("light");
    onOpenEditor();
  };

  const openNodeActions = (node: FileNode) => {
    const isPinned = pinnedPaths.includes(node.path);
    openContextMenu(0, 0, [
      ...(!node.isDir
        ? [
            {
              label: isPinned ? t("mobile.files.unpin") : t("mobile.files.pin"),
              icon: isPinned ? <PinOff size={15} /> : <Pin size={15} />,
              onClick: () => togglePin(node.path),
            },
          ]
        : []),
      {
        label: t("tree.ctx.copyPathRef"),
        icon: <Copy size={15} />,
        children: [
          {
            label: t("tree.ctx.relativePath"),
            onClick: () => {
              void navigator.clipboard?.writeText(node.relativePath);
              pushToast("info", t("status.copiedRelativePath", { path: node.relativePath }));
            },
          },
          {
            label: t("tree.ctx.absolutePath"),
            onClick: () => {
              void navigator.clipboard?.writeText(node.path);
              pushToast("info", t("status.copiedPath", { path: node.path }));
            },
          },
        ],
      },
      { divider: true },
      {
        label: t("tree.ctx.delete"),
        icon: <Trash2 size={15} />,
        danger: true,
        onClick: async () => {
          try {
            await backend.trashEntry(node.path);
            if (currentDir) await refreshDir(currentDir);
            triggerHaptic("medium");
          } catch (err) {
            pushToast("error", String(err));
          }
        },
      },
    ]);
  };

  const handlePullRefresh = async () => {
    if (!currentDir || refreshing) return;
    setRefreshing(true);
    try {
      await refreshDir(currentDir);
      triggerHaptic("light");
    } finally {
      setRefreshing(false);
    }
  };

  const headerHeight = orientation === "landscape" ? "h-[44px]" : "h-[52px]";

  return (
    <div
      className="h-full w-full flex flex-col overflow-hidden relative select-none"
      style={{ backgroundColor: "var(--m-bg)", color: "var(--m-text)" }}
    >
      {/* Top Header */}
      <header
        className={`m-glass-bar ${headerHeight} px-3 flex items-center justify-between gap-2 shrink-0`}
        style={{
          borderBottom: "1px solid var(--m-border)",
        }}
      >
        <button
          type="button"
          onClick={onOpenWorkspaceSheet}
          className="m-pressable flex items-center gap-1.5 min-w-0 py-1.5 px-2 -ml-1 rounded-[10px]"
        >
          <span className="text-[17px] font-bold truncate">
            {rootPath ? projectName : "Houxue"}
          </span>
          <ChevronDown size={16} style={{ color: "var(--m-text-secondary)" }} className="shrink-0" />
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setShowHidden((v) => !v)}
            className="m-pressable w-[40px] h-[40px] rounded-full flex items-center justify-center"
            style={{
              color: showHidden ? "var(--m-accent)" : "var(--m-text-secondary)",
              backgroundColor: showHidden ? "var(--m-accent-soft)" : "transparent",
            }}
            title={t("mobile.files.showHidden")}
            aria-label={t("mobile.files.showHidden")}
          >
            {showHidden ? <Eye size={18} /> : <EyeOff size={18} />}
          </button>
          <button
            type="button"
            onClick={() => setSettingsModalTab("appearance")}
            className="m-pressable w-[40px] h-[40px] rounded-full flex items-center justify-center"
            style={{ color: "var(--m-text-secondary)" }}
            title={t("menu.file.settings")}
            aria-label={t("menu.file.settings")}
          >
            <Settings size={19} />
          </button>
        </div>
      </header>

      {/* Main Scrollable Content */}
      <div
        ref={scrollRef}
        onTouchStart={(e) => {
          if (scrollRef.current && scrollRef.current.scrollTop <= 0) {
            pullStartY.current = e.touches[0].clientY;
          }
        }}
        onTouchMove={(e) => {
          if (pullStartY.current === null) return;
          const dy = e.touches[0].clientY - pullStartY.current;
          if (dy > 0 && scrollRef.current && scrollRef.current.scrollTop <= 0) {
            setPullY(Math.min(64, dy * 0.45));
          }
        }}
        onTouchEnd={() => {
          if (pullY > 44) void handlePullRefresh();
          pullStartY.current = null;
          setPullY(0);
        }}
        className="flex-1 min-h-0 overflow-y-auto px-3 pt-3 pb-24 space-y-4"
      >
        {(pullY > 8 || refreshing) && (
          <div
            className="flex items-center justify-center gap-2 text-[12px] py-1"
            style={{ color: "var(--m-text-secondary)" }}
          >
            <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
            <span>{refreshing ? "..." : t("tree.reload")}</span>
          </div>
        )}

        {!rootPath ? (
          /* Empty Workspace Onboarding Card */
          <div className="m-card p-6 text-center space-y-4 mt-4">
            <div
              className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center"
              style={{ backgroundColor: "var(--m-accent-soft)", color: "var(--m-accent)" }}
            >
              <FolderOpen size={24} />
            </div>
            <div>
              <h2 className="text-[16px] font-semibold">{t("mobile.files.noWorkspace")}</h2>
              <p className="text-[13px] mt-1" style={{ color: "var(--m-text-secondary)" }}>
                {t("git.panel.openWorkspaceHint")}
              </p>
            </div>
            <div className="grid grid-cols-1 gap-2 pt-1">
              <button
                type="button"
                onClick={async () => {
                  if (platform.isMobile) {
                    setWorkspacePickerOpen(true);
                  } else {
                    const chosen = await backend.pickFolder();
                    if (chosen) await requestOpenProject(chosen);
                  }
                }}
                className="m-pressable h-[44px] rounded-[10px] font-medium text-[14px] flex items-center justify-center gap-2"
                style={{ backgroundColor: "var(--m-accent)", color: "#FFFFFF" }}
              >
                <FolderOpen size={17} />
                <span>{t("mobile.files.openProject")}</span>
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setGitCloneModalOpen(true)}
                  className="m-pressable h-[42px] rounded-[10px] font-medium text-[13.5px] flex items-center justify-center gap-1.5"
                  style={{ backgroundColor: "var(--m-surface-subtle)" }}
                >
                  <FolderGit2 size={16} style={{ color: "var(--m-accent)" }} />
                  <span>{t("mobile.files.cloneRepo")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setNewWorkspaceModalOpen(true)}
                  className="m-pressable h-[42px] rounded-[10px] font-medium text-[13.5px] flex items-center justify-center gap-1.5"
                  style={{ backgroundColor: "var(--m-surface-subtle)" }}
                >
                  <FolderPlus size={16} style={{ color: "var(--m-accent)" }} />
                  <span>{t("mobile.files.newWorkspace")}</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Inline Search Capsule */}
            <div className="flex items-center gap-2">
              <div
                className="flex-1 h-[42px] px-3 rounded-[12px] flex items-center gap-2"
                style={{
                  backgroundColor: "var(--m-surface)",
                  border: "1px solid var(--m-border)",
                }}
              >
                <Search size={16} style={{ color: "var(--m-text-secondary)" }} className="shrink-0" />
                <input
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder={t("mobile.files.searchPlaceholder")}
                  className="flex-1 min-w-0 bg-transparent text-[14px] focus:outline-none"
                  style={{ color: "var(--m-text)" }}
                />
                {filterText && (
                  <button
                    type="button"
                    onClick={() => setFilterText("")}
                    className="w-6 h-6 rounded-full flex items-center justify-center"
                    style={{ color: "var(--m-text-secondary)" }}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setGlobalSearchVisible(true)}
                className="m-pressable h-[42px] px-3 rounded-[12px] flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: "var(--m-surface)",
                  border: "1px solid var(--m-border)",
                  color: "var(--m-accent)",
                }}
                title={t("toolbar.findInFiles")}
                aria-label={t("toolbar.findInFiles")}
              >
                <Search size={17} />
              </button>
            </div>

            {/* Open Files Horizontal Chips (shown at workspace root when not filtering) */}
            {filesStack.length === 0 && !filterText && tabs.length > 0 && (
              <section className="space-y-1.5">
                <div
                  className="px-1 text-[11.5px] font-semibold uppercase tracking-wide"
                  style={{ color: "var(--m-text-secondary)" }}
                >
                  {t("mobile.files.openTabs")}
                </div>
                <div className="flex items-center gap-2 overflow-x-auto m-no-scrollbar pb-0.5">
                  {tabs.map((tab) => {
                    const active = tab.path === activeTabPath;
                    return (
                      <button
                        key={tab.path}
                        type="button"
                        onClick={() => handleOpenFile(tab.path)}
                        className="m-pressable h-[38px] px-3 rounded-full flex items-center gap-2 shrink-0 max-w-[200px]"
                        style={{
                          backgroundColor: active ? "var(--m-accent-soft)" : "var(--m-surface)",
                          border: active
                            ? "1px solid var(--m-accent)"
                            : "1px solid var(--m-border)",
                          color: active ? "var(--m-accent)" : "var(--m-text)",
                        }}
                      >
                        <FileTypeIcon name={tab.name} size={15} />
                        <span className="text-[13px] font-medium truncate">{tab.name}</span>
                        {tab.isDirty && (
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: "var(--m-accent)" }}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Pinned / Favorites */}
            {filesStack.length === 0 && !filterText && workspacePinned.length > 0 && (
              <section className="space-y-1.5">
                <div
                  className="px-1 text-[11.5px] font-semibold uppercase tracking-wide"
                  style={{ color: "var(--m-text-secondary)" }}
                >
                  {t("mobile.files.pinned")}
                </div>
                <div className="m-card divide-y" style={{ borderColor: "var(--m-border)" }}>
                  {workspacePinned.map((p) => {
                    const name = basename(p);
                    const rel = relativeTo(rootPath, p) ?? name;
                    return (
                      <div
                        key={p}
                        onClick={() => handleOpenFile(p)}
                        className="m-pressable min-h-[48px] px-3.5 py-2 flex items-center gap-3 cursor-pointer"
                        style={{ borderColor: "var(--m-border)" }}
                      >
                        <FileTypeIcon name={name} size={18} />
                        <div className="flex-1 min-w-0">
                          <div className="text-[14px] font-medium truncate">{name}</div>
                          <div
                            className="text-[11.5px] truncate"
                            style={{ color: "var(--m-text-secondary)" }}
                          >
                            {rel}
                          </div>
                        </div>
                        <Pin size={14} style={{ color: "var(--m-accent)" }} className="shrink-0" />
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Full-Workspace Search Results OR Directory Browser */}
            {filterText.trim() ? (
              <section className="space-y-1.5">
                <div
                  className="px-1 text-[11.5px] font-semibold uppercase tracking-wide flex items-center justify-between"
                  style={{ color: "var(--m-text-secondary)" }}
                >
                  <span>{t("mobile.files.searchResults", { count: searchResults.length })}</span>
                  {searching && <RefreshCw size={12} className="animate-spin" />}
                </div>
                <div className="m-card divide-y" style={{ borderColor: "var(--m-border)" }}>
                  {searchResults.length === 0 && !searching ? (
                    <div
                      className="py-10 text-center text-[13.5px]"
                      style={{ color: "var(--m-text-secondary)" }}
                    >
                      {t("mobile.files.noSearchResults")}
                    </div>
                  ) : (
                    searchResults.map((relPath) => {
                      const norm = relPath.replace(/\\/g, "/");
                      const fileName = norm.split("/").pop() || norm;
                      const dirPart = norm.includes("/")
                        ? norm.slice(0, norm.lastIndexOf("/"))
                        : "";
                      const fullPath = joinPath(rootPath, norm);
                      const gitStatus = statusByRel.get(norm);
                      return (
                        <button
                          key={norm}
                          type="button"
                          onClick={() => handleOpenFile(fullPath)}
                          className="m-pressable w-full min-h-[50px] px-3.5 py-2 flex items-center gap-3 text-left"
                          style={{ borderColor: "var(--m-border)" }}
                        >
                          <FileTypeIcon name={fileName} size={19} />
                          <div className="flex-1 min-w-0">
                            <div className="text-[14.5px] font-medium truncate flex items-center gap-2">
                              <span className="truncate">{fileName}</span>
                              {gitStatus && (
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{
                                    backgroundColor:
                                      gitStatus === "U" || gitStatus === "A"
                                        ? "var(--m-success)"
                                        : gitStatus === "D"
                                          ? "var(--m-danger)"
                                          : "var(--m-accent)",
                                  }}
                                />
                              )}
                            </div>
                            {dirPart && (
                              <div
                                className="text-[11.5px] truncate"
                                style={{ color: "var(--m-text-secondary)" }}
                              >
                                {dirPart}
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </section>
            ) : (
              /* Directory Breadcrumbs & File List Card */
              <section className="space-y-1.5">
                <div className="flex items-center justify-between px-1 gap-2">
                  <div className="flex items-center gap-1 overflow-x-auto m-no-scrollbar text-[12px] font-medium min-w-0">
                    {breadcrumbs.map((bc, idx) => {
                      const isLast = idx === breadcrumbs.length - 1;
                      return (
                        <div key={bc.path} className="flex items-center gap-1 shrink-0">
                          {idx > 0 && (
                            <ChevronRight size={13} style={{ color: "var(--m-text-secondary)" }} />
                          )}
                          <button
                            type="button"
                            onClick={() => onSetFilesStack(bc.stack)}
                            className="py-0.5 px-1 rounded-[6px]"
                            style={{
                              color: isLast ? "var(--m-text)" : "var(--m-accent)",
                              fontWeight: isLast ? 600 : 500,
                            }}
                          >
                            {bc.label}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handlePullRefresh()}
                    className="m-pressable w-[32px] h-[32px] rounded-full flex items-center justify-center shrink-0"
                    style={{ color: "var(--m-text-secondary)" }}
                    aria-label={t("tree.reload")}
                  >
                    <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
                  </button>
                </div>

                <div className="m-card divide-y" style={{ borderColor: "var(--m-border)" }}>
                  {currentEntries.length === 0 ? (
                    <div
                      className="py-10 text-center text-[13.5px]"
                      style={{ color: "var(--m-text-secondary)" }}
                    >
                      {t("mobile.files.emptyDir")}
                    </div>
                  ) : (
                    currentEntries.map((node) => {
                      const relNorm = node.relativePath.replace(/\\/g, "/");
                      const gitStatus = statusByRel.get(relNorm);
                      const ignored = node.isDir && isIgnoredDirName(node.name);
                      return (
                        <div
                          key={node.path}
                          onClick={() => {
                            if (node.isDir) {
                              onPushDir(node.path);
                              triggerHaptic("light");
                            } else {
                              handleOpenFile(node.path);
                            }
                          }}
                          className="m-pressable min-h-[48px] pl-3.5 pr-1.5 py-2 flex items-center gap-3 cursor-pointer"
                          style={{
                            borderColor: "var(--m-border)",
                            opacity: ignored ? 0.55 : 1,
                          }}
                        >
                          <FileTypeIcon name={node.name} isDir={node.isDir} size={20} />
                          <div className="flex-1 min-w-0 flex items-center gap-2">
                            <span className="text-[14.5px] font-medium truncate">{node.name}</span>
                            {gitStatus && (
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{
                                  backgroundColor:
                                    gitStatus === "U" || gitStatus === "A"
                                      ? "var(--m-success)"
                                      : gitStatus === "D"
                                        ? "var(--m-danger)"
                                        : "var(--m-accent)",
                                }}
                              />
                            )}
                          </div>
                          {node.isDir && (
                            <ChevronRight
                              size={16}
                              style={{ color: "var(--m-text-secondary)" }}
                              className="shrink-0"
                            />
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openNodeActions(node);
                            }}
                            className="m-pressable w-[38px] h-[38px] rounded-full flex items-center justify-center shrink-0"
                            style={{ color: "var(--m-text-secondary)" }}
                            aria-label="More actions"
                          >
                            <MoreVertical size={17} />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </section>
            )}
          </>
        )}
      </div>

      {/* Floating Action Button: + New Note */}
      {rootPath && (
        <button
          type="button"
          onClick={() => {
            triggerHaptic("light");
            onOpenNewNoteSheet();
          }}
          className="m-pressable absolute right-4 bottom-4 z-20 h-[48px] px-4 rounded-full shadow-lg flex items-center gap-2 font-semibold text-[14px]"
          style={{ backgroundColor: "var(--m-accent)", color: "#FFFFFF" }}
          aria-label={t("mobile.files.newNote")}
        >
          <FilePlus size={18} strokeWidth={2} />
          <span>{t("mobile.files.newNote")}</span>
        </button>
      )}
    </div>
  );
}
