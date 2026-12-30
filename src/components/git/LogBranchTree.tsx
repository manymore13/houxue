import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Copy,
  Filter,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  Plus,
  RotateCcw,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { BranchInfo } from "../../types/models";
import { useT } from "../../i18n";
import { openContextMenu } from "../../stores/contextMenuStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { IdeaFolderIcon, IdeaSearchIcon } from "../icons/IdeaIcons";

interface BranchTreeNode {
  name: string;
  fullPath: string;
  branch?: BranchInfo;
  children: BranchTreeNode[];
}

function buildBranchTree(list: BranchInfo[]): BranchTreeNode[] {
  const root: BranchTreeNode[] = [];

  const insert = (nodes: BranchTreeNode[], parts: string[], fullPrefix: string, branch: BranchInfo) => {
    const [head, ...rest] = parts;
    const nodePath = fullPrefix ? `${fullPrefix}/${head}` : head;
    if (rest.length === 0) {
      nodes.push({
        name: head,
        fullPath: branch.name,
        branch,
        children: [],
      });
      return;
    }
    let folder = nodes.find((n) => !n.branch && n.name === head);
    if (!folder) {
      folder = { name: head, fullPath: nodePath, children: [] };
      nodes.push(folder);
    }
    insert(folder.children, rest, nodePath, branch);
  };

  for (const b of list) {
    insert(root, b.name.split("/"), "", b);
  }

  const sortNodes = (nodes: BranchTreeNode[]): BranchTreeNode[] => {
    nodes.sort((a, b) => {
      // Current branch first, then main/master, then leaf branches before folders, then alphabetical
      const aCur = a.branch?.current ? 0 : 1;
      const bCur = b.branch?.current ? 0 : 1;
      if (aCur !== bCur) return aCur - bCur;

      const aLeaf = a.branch ? 0 : 1;
      const bLeaf = b.branch ? 0 : 1;
      if (aLeaf !== bLeaf) return aLeaf - bLeaf;

      if (a.branch && b.branch) {
        const aFav = a.name === "main" || a.name === "master" ? 0 : 1;
        const bFav = b.name === "main" || b.name === "master" ? 0 : 1;
        if (aFav !== bFav) return aFav - bFav;
      }
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    });
    for (const n of nodes) {
      if (n.children.length > 0) sortNodes(n.children);
    }
    return nodes;
  };

  return sortNodes(root);
}

export function LogBranchTree({ width }: { width: number }) {
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const t = useT();
  const branches = useGitStore((s) => s.branches);
  const tags = useGitStore((s) => s.tags);
  const currentBranch = useGitStore((s) => s.branch);
  const operationState = useGitStore((s) => s.operationState);
  const logBranch = useGitStore((s) => s.logBranch);
  const setLogBranch = useGitStore((s) => s.setLogBranch);
  const checkoutBranch = useGitStore((s) => s.checkoutBranch);
  const mergeBranch = useGitStore((s) => s.mergeBranch);
  const rebaseBranch = useGitStore((s) => s.rebaseBranch);

  const [query, setQuery] = useState("");
  const [localOpen, setLocalOpen] = useState(true);
  const [remoteOpen, setRemoteOpen] = useState(true);
  const [tagsOpen, setTagsOpen] = useState(true);
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const clickTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (clickTimerRef.current !== null) {
        window.clearTimeout(clickTimerRef.current);
        clickTimerRef.current = null;
      }
    };
  }, []);

  const normQuery = query.trim().toLowerCase();

  const { localTree, remoteTree, filteredTags, localCount, remoteCount } = useMemo(() => {
    const local = branches.filter(
      (b) => !b.remote && (!normQuery || b.name.toLowerCase().includes(normQuery)),
    );
    const remote = branches.filter(
      (b) => b.remote && (!normQuery || b.name.toLowerCase().includes(normQuery)),
    );
    const matchedTags = tags.filter((t) => !normQuery || t.toLowerCase().includes(normQuery));
    return {
      localTree: buildBranchTree(local),
      remoteTree: buildBranchTree(remote),
      filteredTags: matchedTags,
      localCount: local.length,
      remoteCount: remote.length,
    };
  }, [branches, tags, normQuery]);

  const toggleFolder = (key: string) => {
    setExpandedFolders((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSelectRef = (refName: string) => {
    if (!rootPath) return;
    // Clicking an already selected ref toggles back to All branches
    const next = logBranch === refName ? null : refName;
    void setLogBranch(rootPath, next);
  };

  const scheduleSelectRef = (refName: string) => {
    if (clickTimerRef.current !== null) {
      window.clearTimeout(clickTimerRef.current);
    }
    clickTimerRef.current = window.setTimeout(() => {
      clickTimerRef.current = null;
      handleSelectRef(refName);
    }, 220);
  };

  const renderBranchNodes = (nodes: BranchTreeNode[], scope: "local" | "remote", depth: number) => {
    return nodes.map((node) => {
      const indent = 12 + depth * 14;
      if (!node.branch) {
        const key = `${scope}:${node.fullPath}`;
        const isOpen = normQuery ? true : Boolean(expandedFolders[key]);
        return (
          <div key={key}>
            <div
              onClick={() => toggleFolder(key)}
              style={{ paddingLeft: `${indent}px` }}
              className="h-[22px] pr-2 flex items-center gap-1 cursor-pointer hover:bg-[#EDF5FC] text-[12px] text-[#000000]"
            >
              <span className="text-[#6E6E6E] shrink-0">
                {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              </span>
              <IdeaFolderIcon size={14} open={isOpen} className="shrink-0" />
              <span className="truncate">{node.name}</span>
            </div>
            {isOpen && renderBranchNodes(node.children, scope, depth + 1)}
          </div>
        );
      }

      const b = node.branch;
      const isSelected = logBranch === b.name;
      const isFav = !b.remote && (b.name === "main" || b.name === "master");

      return (
        <div
          key={`${scope}:${b.name}`}
          data-longpress
          onClick={() => scheduleSelectRef(b.name)}
          onDoubleClick={() => {
            if (clickTimerRef.current !== null) {
              window.clearTimeout(clickTimerRef.current);
              clickTimerRef.current = null;
            }
            if (
              !rootPath ||
              b.current ||
              operationState !== "none" ||
              useGitStore.getState().busyAction
            ) {
              return;
            }
            void checkoutBranch(rootPath, b.name);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const isDetached =
              !currentBranch || currentBranch === "HEAD" || currentBranch === "(detached)";
            const opBlocked = operationState !== "none" || isDetached;
            const curLabel = currentBranch || "HEAD";
            openContextMenu(e.clientX, e.clientY, [
              {
                label: `Checkout '${b.name}'`,
                icon: <GitBranch size={13} strokeWidth={1.6} />,
                disabled: !rootPath || b.current || operationState !== "none",
                onClick: () => {
                  if (rootPath) void checkoutBranch(rootPath, b.name);
                },
              },
              {
                label: `New Branch from '${b.name}'...`,
                icon: <Plus size={13} strokeWidth={1.8} />,
                disabled: !rootPath,
                onClick: () => {
                  useUiStore.getState().setGitNewBranchTarget({
                    startPoint: b.name,
                    label: b.name,
                  });
                },
              },
              ...(!b.current
                ? [
                    { divider: true as const },
                    {
                      label: `Merge '${b.name}' into '${curLabel}'`,
                      icon: <GitMerge size={13} strokeWidth={1.6} />,
                      disabled: !rootPath || opBlocked,
                      onClick: () => {
                        if (rootPath) void mergeBranch(rootPath, b.name);
                      },
                    },
                    {
                      label: `Rebase '${curLabel}' onto '${b.name}'`,
                      icon: <GitCommitHorizontal size={13} strokeWidth={1.6} />,
                      disabled: !rootPath || opBlocked,
                      onClick: () => {
                        if (rootPath) void rebaseBranch(rootPath, b.name);
                      },
                    },
                    {
                      label: t("git.branches.resetToNamed", { name: b.name }),
                      icon: <RotateCcw size={13} strokeWidth={1.6} />,
                      disabled: !rootPath || operationState !== "none",
                      onClick: () => {
                        useUiStore.getState().setGitResetTarget({
                          target: b.name,
                          label: b.name,
                        });
                      },
                    },
                    {
                      label: t("git.branches.deleteNamed", { name: b.name }),
                      icon: <Trash2 size={13} strokeWidth={1.6} />,
                      disabled: !rootPath || operationState !== "none",
                      onClick: () => {
                        useUiStore.getState().setGitDeleteBranchTarget({
                          name: b.name,
                          remote: Boolean(b.remote),
                        });
                      },
                    },
                  ]
                : []),
              { divider: true },
              {
                label: isSelected ? t("git.branches.clearLogFilter") : t("git.branches.filterByBranch"),
                icon: <Filter size={13} strokeWidth={1.6} />,
                onClick: () => handleSelectRef(b.name),
              },
              { divider: true },
              {
                label: t("git.branches.copyBranchName"),
                icon: <Copy size={13} strokeWidth={1.6} />,
                onClick: () => {
                  void navigator.clipboard?.writeText(b.name);
                  useUiStore.getState().setStatusMessage(t("git.branches.copiedBranchName", { name: b.name }));
                },
              },
            ]);
          }}
          style={{ paddingLeft: `${indent + 14}px` }}
          title={
            b.current
              ? t("git.branches.currentTitle", { name: b.name })
              : t("git.branches.otherTitle", { name: b.name })
          }
          className={`idea-tree-row group h-[22px] pr-2 flex items-center gap-1.5 cursor-pointer text-[12px] ${
            isSelected ? "selected" : "hover:bg-[#EDF5FC] text-[#000000]"
          }`}
        >
          {isFav ? (
            <Star
              size={12}
              className="shrink-0 text-[#E5A93C] fill-[#F4AF3D]"
              strokeWidth={1.6}
            />
          ) : (
            <GitBranch
              size={12}
              className={`shrink-0 ${b.current ? "text-[#4083C9]" : "text-[#6E6E6E]"}`}
              strokeWidth={1.7}
            />
          )}
          <span className={`truncate ${b.current ? "font-semibold" : ""}`}>{node.name}</span>
          {(b.ahead ?? 0) > 0 && (
            <span className="inline-flex items-center text-[10px] text-[#59A869] shrink-0 ml-0.5">
              <ArrowUpRight size={10} strokeWidth={2} />
              {b.ahead}
            </span>
          )}
          {(b.behind ?? 0) > 0 && (
            <span className="inline-flex items-center text-[10px] text-[#389FD6] shrink-0">
              <ArrowDownLeft size={10} strokeWidth={2} />
              {b.behind}
            </span>
          )}
          {!b.current && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (rootPath) void checkoutBranch(rootPath, b.name);
              }}
              className="idea-row-action hidden group-hover:inline-flex ml-auto px-1 text-[10px] text-[#2675BF] hover:bg-[#DFDFDF] rounded-[2px] shrink-0"
              title={t("git.branches.checkoutTitle", { name: b.name })}
            >
              {t("git.branches.checkout")}
            </button>
          )}
        </div>
      );
    });
  };

  const headSelected = logBranch === "HEAD";

  return (
    <div
      style={{ width: `${width}px` }}
      tabIndex={0}
      className="idea-tree idea-tool-surface min-w-[130px] flex flex-col shrink-0 bg-[#FFFFFF] focus:outline-none overflow-hidden"
    >
      {/* 分支搜索框 */}
      <div className="h-[26px] px-2 bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center gap-1.5 shrink-0">
        <IdeaSearchIcon size={13} className="shrink-0" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("git.branches.searchPlaceholder")}
          className="flex-1 min-w-0 bg-transparent text-[12px] text-[#000000] focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            className="p-0.5 rounded-[2px] hover:bg-[#DFDFDF] text-[#6E6E6E]"
            title={t("git.branches.clearFilter")}
          >
            <X size={11} />
          </button>
        )}
      </div>

      {/* 分支与标签树 */}
      <div className="flex-1 min-h-0 overflow-y-auto py-0.5 select-none">
        {/* HEAD (Current Branch) */}
        {(!normQuery || "head current branch".includes(normQuery) || currentBranch.toLowerCase().includes(normQuery)) && (
          <div
            onClick={() => handleSelectRef("HEAD")}
            title={t("git.branches.headTitle", { branch: currentBranch || "HEAD" })}
            className={`idea-tree-row h-[22px] pl-4 pr-2 flex items-center gap-1.5 cursor-pointer text-[12px] ${
              headSelected ? "selected" : "hover:bg-[#EDF5FC] text-[#000000]"
            }`}
          >
            <span className="truncate">{t("git.branches.head")}</span>
          </div>
        )}

        {/* Local Branches */}
        <div>
          <div
            onClick={() => setLocalOpen((v) => !v)}
            className="h-[22px] px-1.5 flex items-center gap-1 cursor-pointer hover:bg-[#EDF5FC] text-[12px] text-[#000000]"
          >
            <span className="text-[#6E6E6E] shrink-0">
              {localOpen || normQuery ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            </span>
            <span className="truncate">{t("git.branches.local")}</span>
            {localCount > 0 && (
              <span className="text-[10.5px] text-[#787878] ml-auto">{localCount}</span>
            )}
          </div>
          {(localOpen || normQuery) &&
            (localTree.length === 0 ? (
              <div className="pl-7 py-0.5 text-[11px] text-[#787878]">{t("git.branches.noLocal")}</div>
            ) : (
              renderBranchNodes(localTree, "local", 1)
            ))}
        </div>

        {/* Remote Branches */}
        <div>
          <div
            onClick={() => setRemoteOpen((v) => !v)}
            className="h-[22px] px-1.5 flex items-center gap-1 cursor-pointer hover:bg-[#EDF5FC] text-[12px] text-[#000000]"
          >
            <span className="text-[#6E6E6E] shrink-0">
              {remoteOpen || normQuery ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            </span>
            <span className="truncate">{t("git.branches.remote")}</span>
            {remoteCount > 0 && (
              <span className="text-[10.5px] text-[#787878] ml-auto">{remoteCount}</span>
            )}
          </div>
          {(remoteOpen || normQuery) &&
            (remoteTree.length === 0 ? (
              <div className="pl-7 py-0.5 text-[11px] text-[#787878]">{t("git.branches.noRemote")}</div>
            ) : (
              renderBranchNodes(remoteTree, "remote", 1)
            ))}
        </div>

        {/* Tags */}
        {(tags.length > 0 || !normQuery) && (
          <div>
            <div
              onClick={() => setTagsOpen((v) => !v)}
              className="h-[22px] px-1.5 flex items-center gap-1 cursor-pointer hover:bg-[#EDF5FC] text-[12px] text-[#000000]"
            >
              <span className="text-[#6E6E6E] shrink-0">
                {tagsOpen || normQuery ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              </span>
              <span className="truncate">{t("git.branches.tags")}</span>
              {filteredTags.length > 0 && (
                <span className="text-[10.5px] text-[#787878] ml-auto">{filteredTags.length}</span>
              )}
            </div>
            {(tagsOpen || normQuery) &&
              (filteredTags.length === 0 ? (
                <div className="pl-7 py-0.5 text-[11px] text-[#787878]">{t("git.branches.noTags")}</div>
              ) : (
                filteredTags.map((tag) => {
                  const isSelected = logBranch === tag;
                  return (
                    <div
                      key={tag}
                      data-longpress
                      onClick={() => handleSelectRef(tag)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        openContextMenu(e.clientX, e.clientY, [
                          {
                            label: isSelected ? t("git.branches.clearLogFilter") : t("git.branches.filterByTag"),
                            icon: <Filter size={13} strokeWidth={1.6} />,
                            onClick: () => handleSelectRef(tag),
                          },
                          {
                            label: t("git.log.pushTagNamed", { tag }),
                            icon: <Upload size={13} strokeWidth={1.6} />,
                            disabled: !rootPath,
                            onClick: () => {
                              if (rootPath) void useGitStore.getState().pushTag(rootPath, tag);
                            },
                          },
                          { divider: true },
                          {
                            label: t("git.branches.copyTagName"),
                            icon: <Copy size={13} strokeWidth={1.6} />,
                            onClick: () => {
                              void navigator.clipboard?.writeText(tag);
                              useUiStore.getState().setStatusMessage(t("git.branches.copiedTagName", { name: tag }));
                            },
                          },
                          { divider: true },
                          {
                            label: t("git.log.deleteTag") + "...",
                            icon: <Trash2 size={13} strokeWidth={1.6} />,
                            danger: true,
                            disabled: !rootPath,
                            onClick: () => {
                              useUiStore.getState().setGitDeleteTagName(tag);
                            },
                          },
                        ]);
                      }}
                      title={t("git.branches.tagTitle", { name: tag })}
                      className={`idea-tree-row h-[22px] pl-7 pr-2 flex items-center gap-1.5 cursor-pointer text-[12px] ${
                        isSelected ? "selected" : "hover:bg-[#EDF5FC] text-[#000000]"
                      }`}
                    >
                      <Tag size={12} className="shrink-0 text-[#6E6E6E]" strokeWidth={1.6} />
                      <span className="truncate">{tag}</span>
                    </div>
                  );
                })
              ))}
          </div>
        )}
      </div>
    </div>
  );
}
