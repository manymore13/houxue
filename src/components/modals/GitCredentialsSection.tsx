import { useEffect, useRef, useState } from "react";
import { ExternalLink, KeyRound, Trash2, UserCheck, X } from "lucide-react";
import { backend } from "../../services/backend";
import { useUiStore } from "../../stores/uiStore";
import type { GitCredentialSummary } from "../../types/models";

const INPUT_CLASS =
  "w-full px-2 py-1 border border-[#C4C4C4] rounded-[2px] bg-white text-[12px] focus:outline-none focus:border-[#2675BF]";

interface HostPreset {
  id: string;
  label: string;
  host: string;
  usernameHint: string;
  tokenUrl: string;
  scopeHint: string;
}

/** The three hosts people actually push to; clicking one fills everything but the token. */
const HOST_PRESETS: HostPreset[] = [
  {
    id: "gitee",
    label: "Gitee",
    host: "gitee.com",
    usernameHint: "个性地址（gitee.com/xxx 里的 xxx）",
    tokenUrl: "https://gitee.com/profile/personal_access_tokens",
    scopeHint: "勾选 projects（仓库读写），需要管理 Issue 再加 issues",
  },
  {
    id: "github",
    label: "GitHub",
    host: "github.com",
    usernameHint: "GitHub 用户名",
    tokenUrl: "https://github.com/settings/tokens",
    scopeHint: "勾选 repo（经典令牌），或用 fine-grained 令牌授予 Contents 读写",
  },
  {
    id: "gitlab",
    label: "GitLab",
    host: "gitlab.com",
    usernameHint: "GitLab 用户名",
    tokenUrl: "https://gitlab.com/-/user_settings/personal_access_tokens",
    scopeHint: "勾选 write_repository",
  },
];

/**
 * Mirrors `normalize_host()` on the Rust side so the UI can preview exactly what
 * gets stored: accepts `gitee.com`, a full repo URL, or a URL with port.
 */
function previewHost(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === "") return "";
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(candidate);
    return url.port ? `${url.hostname.toLowerCase()}:${url.port}` : url.hostname.toLowerCase();
  } catch {
    return "";
  }
}


/** Rust stores `updatedAt` as epoch seconds. */
function formatUpdatedAt(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "—";
  const date = new Date(seconds * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

export function GitCredentialsSection() {
  const pushToast = useUiStore((s) => s.pushToast);

  const [credentials, setCredentials] = useState<GitCredentialSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [authorName, setAuthorName] = useState("");
  const [authorEmail, setAuthorEmail] = useState("");
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [identityError, setIdentityError] = useState<string | null>(null);

  const [host, setHost] = useState("");
  const [username, setUsername] = useState("");
  const [token, setToken] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const usernameRef = useRef<HTMLInputElement>(null);

  const effectiveHost = previewHost(host);
  const activePreset = HOST_PRESETS.find((p) => p.host === effectiveHost) ?? null;

  const applyPreset = (preset: HostPreset) => {
    setHost(preset.host);
    setError(null);
    usernameRef.current?.focus();
  };

  const refresh = async () => {
    setLoading(true);
    try {
      const [list, identity] = await Promise.all([
        backend.listGitCredentials(),
        backend.getGitIdentity(),
      ]);
      setCredentials(list);
      if (identity) {
        setAuthorName(identity.name);
        setAuthorEmail(identity.email);
      }
      setError(null);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const canSaveIdentity =
    authorName.trim() !== "" && authorEmail.trim() !== "" && !savingIdentity;

  const handleSaveIdentity = async () => {
    if (!canSaveIdentity) return;
    setSavingIdentity(true);
    setIdentityError(null);
    try {
      const saved = await backend.saveGitIdentity(authorName, authorEmail);
      setAuthorName(saved.name);
      setAuthorEmail(saved.email);
      pushToast("success", `Saved Git author: ${saved.name} <${saved.email}>`);
    } catch (err) {
      setIdentityError(String(err));
    } finally {
      setSavingIdentity(false);
    }
  };

  const canSave = host.trim() !== "" && username.trim() !== "" && token.trim() !== "" && !saving;

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await backend.saveGitCredential(host, username, token);
      setHost("");
      setUsername("");
      setToken("");
      await refresh();
      pushToast("success", `Saved credentials for ${saved.host}`);
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (targetHost: string) => {
    try {
      await backend.deleteGitCredential(targetHost);
      setConfirmDelete(null);
      await refresh();
      pushToast("info", `Removed credentials for ${targetHost}`);
    } catch (err) {
      setError(String(err));
    }
  };

  return (
    <div className="space-y-4">
      {/* Author identity */}
      <div className="pb-1.5 border-b border-[#E5E5E5]">
        <h3 className="text-[13px] font-semibold">Git Author Identity</h3>
        <p className="text-[11px] text-[#787878] mt-0.5">
          Used as commit author on mobile or when a repository has no local{" "}
          <span className="font-mono">user.name</span> /{" "}
          <span className="font-mono">user.email</span> configured.
        </p>
      </div>

      <div className="border border-[#D9D9D9] rounded-[2px] p-3 space-y-2 bg-[#FAFAFA]">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#333333]">
          <UserCheck size={12} className="text-[#6E6E6E]" />
          <span>Default commit author</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-0.5">
            <span className="block text-[11px] text-[#595959]">Name</span>
            <input
              type="text"
              value={authorName}
              spellCheck={false}
              onChange={(e) => {
                setAuthorName(e.target.value);
                setIdentityError(null);
              }}
              placeholder="Your Name"
              className={INPUT_CLASS}
            />
          </label>
          <label className="space-y-0.5">
            <span className="block text-[11px] text-[#595959]">Email</span>
            <input
              type="email"
              value={authorEmail}
              spellCheck={false}
              onChange={(e) => {
                setAuthorEmail(e.target.value);
                setIdentityError(null);
              }}
              placeholder="you@example.com"
              className={`${INPUT_CLASS} font-mono`}
            />
          </label>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] text-[#8A8A8A]">
            Stored locally; takes effect immediately for new commits and tags.
          </span>
          <button
            type="button"
            disabled={!canSaveIdentity}
            onClick={() => void handleSaveIdentity()}
            className="px-3 py-1 bg-[#2675BF] text-white rounded-[3px] hover:bg-[#1E63A6] disabled:opacity-50 font-medium"
          >
            {savingIdentity ? "Saving…" : "Save Identity"}
          </button>
        </div>
        {identityError && (
          <div className="text-[11px] text-[#C93B3B] whitespace-pre-wrap border border-[#E8C4C4] bg-[#FDF4F4] px-2 py-1.5 rounded-[2px]">
            {identityError}
          </div>
        )}
      </div>

      <div className="pb-1.5 border-b border-[#E5E5E5]">
        <h3 className="text-[13px] font-semibold">Git Credentials</h3>
        <p className="text-[11px] text-[#787878] mt-0.5">
          Personal access tokens are stored on this device only and applied to
          matching HTTPS remotes. Tokens are never shown in full.
        </p>
      </div>

      {/* Add / overwrite */}
      <div className="border border-[#D9D9D9] rounded-[2px] p-3 space-y-2 bg-[#FAFAFA]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#333333]">
            <KeyRound size={12} className="text-[#6E6E6E]" />
            <span>Add or overwrite</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="text-[10px] text-[#8A8A8A]">快速填充</span>
            {HOST_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset)}
                className={`px-2 py-0.5 rounded-[2px] border text-[11px] transition-colors ${
                  activePreset?.id === preset.id
                    ? "border-[#2675BF] bg-[#EDF5FC] text-[#1E63A6] font-medium"
                    : "border-[#C4C4C4] bg-white text-[#333333] hover:border-[#2675BF] hover:text-[#1E63A6]"
                }`}
                title={`填充 host=${preset.host}`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-0.5">
            <span className="block text-[11px] text-[#595959]">Host</span>
            <input
              type="text"
              value={host}
              spellCheck={false}
              onChange={(e) => {
                setHost(e.target.value);
                setError(null);
              }}
              placeholder="gitee.com 或直接粘贴仓库地址"
              className={`${INPUT_CLASS} font-mono`}
            />
            <span className="block text-[10px] text-[#8A8A8A] truncate">
              {host.trim() === ""
                ? "支持 https://host/user/repo.git 形式，自动取主机"
                : effectiveHost
                  ? `将保存为 ${effectiveHost}`
                  : "无法识别该地址"}
            </span>
          </label>
          <label className="space-y-0.5">
            <span className="block text-[11px] text-[#595959]">Username</span>
            <input
              ref={usernameRef}
              type="text"
              value={username}
              spellCheck={false}
              onChange={(e) => {
                setUsername(e.target.value);
                setError(null);
              }}
              placeholder={activePreset?.usernameHint ?? "git"}
              className={`${INPUT_CLASS} font-mono`}
            />
            <span className="block text-[10px] text-[#8A8A8A] truncate">
              {activePreset?.usernameHint ?? "该主机上的账号名"}
            </span>
          </label>
        </div>
        <label className="space-y-0.5 block">
          <span className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-[#595959]">Personal Access Token</span>
            {activePreset && (
              <button
                type="button"
                onClick={() => void backend.openExternalUrl(activePreset.tokenUrl)}
                className="inline-flex items-center gap-0.5 text-[10px] text-[#2675BF] hover:underline"
              >
                去 {activePreset.label} 生成令牌
                <ExternalLink size={9} />
              </button>
            )}
          </span>
          <input
            type="password"
            value={token}
            onChange={(e) => {
              setToken(e.target.value);
              setError(null);
            }}
            placeholder={activePreset?.id === "gitee" ? "粘贴私人令牌" : "ghp_..."}
            autoComplete="off"
            className={`${INPUT_CLASS} font-mono`}
          />
        </label>
        {activePreset && (
          <div className="text-[10px] text-[#6E6E6E] bg-[#F2F7FC] border border-[#CFE0F0] rounded-[2px] px-2 py-1">
            权限：{activePreset.scopeHint}。令牌只显示一次，请立即复制。
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] text-[#8A8A8A]">
            Saving an existing host replaces its token.
          </span>
          <button
            type="button"
            disabled={!canSave}
            onClick={() => void handleSave()}
            className="px-3 py-1 bg-[#2675BF] text-white rounded-[3px] hover:bg-[#1E63A6] disabled:opacity-50 font-medium"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>

      {error && (
        <div className="text-[11px] text-[#C93B3B] whitespace-pre-wrap border border-[#E8C4C4] bg-[#FDF4F4] px-2 py-1.5 rounded-[2px]">
          {error}
        </div>
      )}

      {/* Stored credentials */}
      <div className="border border-[#D9D9D9] rounded-[2px] overflow-hidden">
        <table className="w-full text-[11px] border-collapse">
          <thead>
            <tr className="bg-[#F2F2F2] border-b border-[#D9D9D9] text-[#595959]">
              <th className="py-1.5 px-2.5 text-left font-medium">Host</th>
              <th className="py-1.5 px-2.5 text-left font-medium">Username</th>
              <th className="py-1.5 px-2.5 text-left font-medium">Token</th>
              <th className="py-1.5 px-2.5 text-left font-medium w-32">Updated</th>
              <th className="py-1.5 px-1.5 w-16" />
            </tr>
          </thead>
          <tbody>
            {credentials.map((cred) => (
              <tr
                key={cred.host}
                className="border-b border-[#F0F0F0] last:border-b-0 hover:bg-[#EDF5FC]"
              >
                <td className="py-1.5 px-2.5 font-mono text-[#000000]">{cred.host}</td>
                <td className="py-1.5 px-2.5 font-mono">{cred.username}</td>
                <td className="py-1.5 px-2.5 font-mono text-[#787878]">
                  {cred.tokenPreview}
                </td>
                <td className="py-1.5 px-2.5 text-[#787878]">
                  {formatUpdatedAt(cred.updatedAt)}
                </td>
                <td className="py-1 px-1.5 text-center">
                  {confirmDelete === cred.host ? (
                    <span className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleDelete(cred.host)}
                        className="px-1.5 py-0.5 rounded-[2px] bg-[#C93B3B] text-white hover:bg-[#A82F2F]"
                        title="Confirm removal"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(null)}
                        className="p-0.5 text-[#787878] hover:text-[#000000] rounded-[2px] hover:bg-[#DFDFDF]"
                        title="Cancel"
                      >
                        <X size={11} />
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(cred.host)}
                      className="p-0.5 text-[#787878] hover:text-[#C93B3B] rounded-[2px] hover:bg-[#DFDFDF]"
                      title={`Remove credentials for ${cred.host}`}
                    >
                      <Trash2 size={11} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {credentials.length === 0 && (
              <tr>
                <td colSpan={5} className="py-4 text-center text-[#787878]">
                  {loading ? "Loading…" : "No stored credentials yet"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="text-[11px] text-[#787878]">
        Token 只对该主机的 <span className="font-mono">HTTPS</span> 远端生效（
        <span className="font-mono">git@host:</span> 形式的 SSH 地址走本机 SSH agent，
        不使用这里的令牌）。设置后立即生效，不需要点 OK / Apply。克隆私有仓库仍需系统{" "}
        <span className="font-mono">git</span> 的凭据，这里的令牌只覆盖 fetch / pull / push。
      </p>
    </div>
  );
}
