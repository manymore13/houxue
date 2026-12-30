import { useEffect, useRef, useState } from "react";
import { Tag, X } from "lucide-react";
import { useT, type MessageKey } from "../../i18n";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";

function validateTagName(raw: string): MessageKey | null {
  const name = raw.trim();
  if (!name) return "modal.gitNewTag.emptyErr";
  if (name.startsWith("-") || name.startsWith("/") || name.endsWith("/") || name.endsWith(".")) {
    return "modal.gitNewTag.invalidFormatErr";
  }
  if (/[\s~^:?*[\]\\]/.test(name) || name.includes("..") || name.includes("@{") || name.endsWith(".lock")) {
    return "modal.gitNewTag.invalidCharsErr";
  }
  return null;
}

export function GitNewTagModal() {
  const t = useT();
  const target = useUiStore((s) => s.gitNewTagTarget);
  const setTarget = useUiStore((s) => s.setGitNewTagTarget);
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const existingTags = useGitStore((s) => s.tags);
  const createTag = useGitStore((s) => s.createTag);

  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [force, setForce] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (target) {
      setName("");
      setMessage("");
      setForce(false);
      setError(null);
      setBusy(false);
      window.setTimeout(() => nameInputRef.current?.focus(), 20);
    }
  }, [target]);

  if (!target || !rootPath) return null;

  const trimmedName = name.trim();
  const alreadyExists = trimmedName.length > 0 && existingTags.includes(trimmedName);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const validationErr = validateTagName(name);
    if (validationErr) {
      setError(t(validationErr));
      return;
    }
    if (alreadyExists && !force) {
      setError(t("modal.gitNewTag.existsErr", { name: trimmedName }));
      return;
    }

    setBusy(true);
    setError(null);
    const ok = await createTag(
      rootPath,
      trimmedName,
      target.hash,
      message.trim() || undefined,
      force,
    );
    setBusy(false);
    if (ok) {
      setTarget(null);
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) setTarget(null);
      }}
      className="fixed inset-0 z-50 bg-black/20 flex items-center justify-center p-4 select-none"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-[440px] max-w-[92vw] bg-[#F2F2F2] border border-[#A0A0A0] shadow-xl text-[12px] text-[#000000]"
      >
        <div className="h-[30px] px-3 border-b border-[#D1D1D1] flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-semibold">
            <Tag size={14} className="text-[#92400E]" strokeWidth={1.7} />
            <span>{t("modal.gitNewTag.title")}</span>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => setTarget(null)}
            className="w-5 h-5 flex items-center justify-center rounded-[2px] hover:bg-[#DFDFDF] text-[#595959]"
          >
            <X size={13} />
          </button>
        </div>

        <div className="p-3.5 bg-white space-y-3">
          {/* Target Commit */}
          <div className="flex items-center gap-2 text-[11.5px]">
            <span className="w-[68px] shrink-0 text-[#595959]">{t("modal.gitNewTag.commit")}</span>
            <div className="flex-1 min-w-0 flex items-center gap-1.5 px-2 py-1 bg-[#F7F7F7] border border-[#E0E0E0] rounded-[2px]">
              <span className="font-mono text-[#0032A0] shrink-0">
                {target.shortHash || target.hash?.slice(0, 7) || "HEAD"}
              </span>
              {target.message && (
                <span className="truncate text-[#333333]" title={target.message}>
                  {target.message}
                </span>
              )}
            </div>
          </div>

          {/* Tag Name */}
          <div className="flex items-center gap-2">
            <label htmlFor="git-tag-name" className="w-[68px] shrink-0 text-[#000000]">
              {t("modal.gitNewTag.tagName")}
            </label>
            <input
              id="git-tag-name"
              ref={nameInputRef}
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g. v1.0.0"
              className="flex-1 min-w-0 h-[24px] px-2 bg-white border border-[#C4C4C4] rounded-[2px] font-mono text-[12px] text-[#000000] focus:outline-none focus:border-[#4F9EE3]"
            />
          </div>

          {/* Optional Message (Annotated Tag) */}
          <div className="flex items-start gap-2">
            <label htmlFor="git-tag-message" className="w-[68px] shrink-0 pt-1 text-[#000000]">
              {t("modal.gitNewTag.message")}
            </label>
            <div className="flex-1 min-w-0">
              <textarea
                id="git-tag-message"
                rows={3}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                    e.preventDefault();
                    void handleSubmit();
                  }
                }}
                placeholder={t("modal.gitNewTag.messagePlaceholder")}
                className="w-full px-2 py-1.5 bg-white border border-[#C4C4C4] rounded-[2px] text-[12px] leading-[1.35] text-[#000000] resize-none focus:outline-none focus:border-[#4F9EE3]"
              />
            </div>
          </div>

          {/* Force option */}
          <div className="flex items-center gap-2 pl-[76px]">
            <label className="inline-flex items-center gap-1.5 text-[11.5px] text-[#000000] cursor-pointer">
              <input
                type="checkbox"
                checked={force}
                onChange={(e) => {
                  setForce(e.target.checked);
                  if (error) setError(null);
                }}
                className="accent-[#3672B8]"
              />
              <span>{t("modal.gitNewTag.force")}</span>
            </label>
          </div>

          {alreadyExists && !force && !error && (
            <div className="pl-[76px] text-[11px] text-[#B45309]">
              {t("modal.gitNewTag.exists", { name: trimmedName })}
            </div>
          )}

          {error && (
            <div className="pl-[76px] text-[11px] text-[#C7222D]">{error}</div>
          )}
        </div>

        <div className="px-3 py-2 bg-[#F2F2F2] border-t border-[#D1D1D1] flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => setTarget(null)}
            className="px-3 py-1 idea-btn-default"
          >
            {t("common.cancel")}
          </button>
          <button
            type="submit"
            disabled={busy || !trimmedName}
            className="px-3 py-1 idea-btn-primary disabled:opacity-50"
          >
            {busy ? t("modal.gitNewTag.creating") : t("modal.gitNewTag.create")}
          </button>
        </div>
      </form>
    </div>
  );
}
