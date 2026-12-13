import { useEffect, useRef, useState } from "react";
import { Check, ExternalLink, Eye, EyeOff, KeyRound, Pencil, Trash2, UserCheck, X } from "lucide-react";
import { backend } from "../../services/backend";
import { useUiStore } from "../../stores/uiStore";
import type { GitCredentialSummary, GitIdentity } from "../../types/models";

const INPUT_CLASS =
  "w-full px-2 py-1 border border-[#C4C4C4] rounded-[2px] bg-white text-[12px] focus:outline-none focus:border-[#2675BF]";

interface HostPreset {
  id: string;
  label: string;
  host: string;
  usernamePlaceholder: string;
  usernameHint: string;
  tokenPlaceholder: string;
  tokenUrl: string;
  scopeHint: string;
}

/** The three hosts people actually push to; clicking one fills everything but the token. */
const HOST_PRESETS: HostPreset[] = [
  {
    id: "github",
    label: "GitHub",
    host: "github.com",
    usernamePlaceholder: "octocat",
    usernameHint: "GitHub username",
    tokenPlaceholder: "ghp_...",
    tokenUrl: "https://github.com/settings/tokens",
    scopeHint: "Select repo (classic) or grant Contents read/write (fine-grained).",
  },
  {
    id: "gitlab",
    label: "GitLab",
    host: "gitlab.com",
    usernamePlaceholder: "username",
    usernameHint: "GitLab username",
    tokenPlaceholder: "glpat-...",
    tokenUrl: "https://gitlab.com/-/user_settings/personal_access_tokens",
    scopeHint: "Select write_repository.",
  },
  {
    id: "gitee",
    label: "Gitee",
    host: "gitee.com",
    usernamePlaceholder: "username",
    usernameHint: "Gitee handle (xxx in gitee.com/xxx)",
    tokenPlaceholder: "Paste personal access token",
    tokenUrl: "https://gitee.com/profile/personal_access_tokens",
    scopeHint: "Select projects (and issues if needed).",
  },
];

function isSshAddress(raw: string): boolean {
  const trimmed = raw.trim();
  return /^git@|^ssh:\/\//i.test(trimmed);
}

/**
 * Mirrors `normalize_host()` on the Rust side so the UI can preview exactly what
 * gets stored: accepts `github.com`, a full HTTPS repo URL, or a URL with port.
 */
function previewHost(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === "" || /\s/.test(trimmed) || isSshAddress(trimmed)) return "";
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(candidate);
    if (!url.hostname) return "";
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

  const [savedIdentity, setSavedIdentity] = useState<GitIdentity | null>(null);
  const [authorName, setAuthorName] = useState("");
  const [authorEmail, setAuthorEmail] = useState("");
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [identityError, setIdentityError] = useState<string | null>(null);

  const [host, setHost] = useState("");
  const [username, setUsername] = useState("");
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const usernameRef = useRef<HTMLInputElement>(null);
  const tokenRef = useRef<HTMLInputElement>(null);

  const trimmedHost = host.trim();
  const sshHostDetected = isSshAddress(trimmedHost);
  const effectiveHost = previewHost(trimmedHost);
  const activePreset = HOST_PRESETS.find((p) => p.host === effectiveHost) ?? null;
  const existingCredential = effectiveHost
    ? (credentials.find((c) => c.host === effectiveHost) ?? null)
    : null;

  const applyPreset = (preset: HostPreset) => {
    const existing = credentials.find((c) => c.host === preset.host);
    setHost(preset.host);
    setError(null);
    if (existing) {
      setUsername(existing.username);
      requestAnimationFrame(() => tokenRef.current?.focus());
    } else {
      requestAnimationFrame(() => usernameRef.current?.focus());
    }
  };

  const handleEditCredential = (cred: GitCredentialSummary) => {
    setHost(cred.host);
    setUsername(cred.username);
    setToken("");
    setShowToken(false);
    setConfirmDelete(null);
    setError(null);
    requestAnimationFrame(() => tokenRef.current?.focus());
  };

  const handleClearForm = () => {
    setHost("");
    setUsername("");
    setToken("");
    setShowToken(false);
    setError(null);
  };

  const refresh = async () => {
    setLoading(true);
    try {
      const [list, identity] = await Promise.all([
        backend.listGitCredentials(),
        backend.getGitIdentity(),
      ]);
      setCredentials(list);
      setSavedIdentity(identity ?? null);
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

  const isIdentityDirty =
    authorName.trim() !== (savedIdentity?.name ?? "") ||
    authorEmail.trim() !== (savedIdentity?.email ?? "");

  const canSaveIdentity =
    authorName.trim() !== "" &&
    authorEmail.trim() !== "" &&
    isIdentityDirty &&
    !savingIdentity;

  const handleSaveIdentity = async () => {
    if (!canSaveIdentity) return;
    setSavingIdentity(true);
    setIdentityError(null);
    try {
      const saved = await backend.saveGitIdentity(authorName, authorEmail);
      setSavedIdentity(saved);
      setAuthorName(saved.name);
      setAuthorEmail(saved.email);
      pushToast("success", `Saved Git author: ${saved.name} <${saved.email}>`);
    } catch (err) {
      setIdentityError(String(err));
    } finally {
      setSavingIdentity(false);
    }
  };

  const hasFormContent = host !== "" || username !== "" || token !== "";
  const canSave =
    effectiveHost !== "" &&
    username.trim() !== "" &&
    token.trim() !== "" &&
    !saving;

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await backend.saveGitCredential(host, username, token);
      setHost("");
      setUsername("");
      setToken("");
      setShowToken(false);
      await refresh();
      pushToast(
        "success",
        existingCredential
          ? `Updated credentials for ${saved.host}`
          : `Saved credentials for ${saved.host}`,
      );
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

  const hostStatusText =
    trimmedHost === ""
      ? "Accepts hostname or HTTPS repo URL (auto-extracts host)"
      : sshHostDetected
        ? "SSH remotes use your system SSH agent, not HTTPS tokens."
        : !effectiveHost
          ? "Invalid host or URL"
          : existingCredential
            ? `Will update existing credential for ${effectiveHost}`
            : `Will save as ${effectiveHost}`;

  const hostStatusClass =
    trimmedHost === ""
      ? "text-[#8A8A8A]"
      : sshHostDetected || !effectiveHost
        ? "text-[#C93B3B]"
        : existingCredential
          ? "text-[#2675BF]"
          : "text-[#8A8A8A]";

  return (
    <div className="space-y-3.5">
      {/* Author identity */}
      <div className="pb-1.5 border-b border-[#E5E5E5]">
        <h3 className="text-[13px] font-semibold">Git Author Identity</h3>
        <p className="text-[11px] text-[#787878] mt-0.5">
          Used as commit author on mobile or when a repository has no local{" "}
          <span className="font-mono">user.name</span> /{" "}
          <span className="font-mono">user.email</span> configured.
        </p>
      </div>

      <div className="border border-[#D9D9D9] rounded-[2px] p-2.5 space-y-2 bg-[#FAFAFA]">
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
              onKeyDown={(e) => {
                if (e.key === "Enter" && canSaveIdentity) {
                  e.preventDefault();
                  void handleSaveIdentity();
                }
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
              onKeyDown={(e) => {
                if (e.key === "Enter" && canSaveIdentity) {
                  e.preventDefault();
                  void handleSaveIdentity();
                }
              }}
              placeholder="you@example.com"
              className={`${INPUT_CLASS} font-mono`}
            />
          </label>
        </div>
        <div className="flex items-center justify-between gap-2">
          {savedIdentity && !isIdentityDirty ? (
            <span className="inline-flex items-center gap-1 text-[10px] text-[#8A8A8A]">
              <Check size={11} className="text-[#389E47]" />
              <span>Saved locally; active for new commits and tags.</span>
            </span>
          ) : isIdentityDirty ? (
            <span className="text-[10px] text-[#8A8A8A]">
              Unsaved changes; takes effect immediately once saved.
            </span>
          ) : (
            <span className="text-[10px] text-[#8A8A8A]">
              Stored locally; takes effect immediately for new commits and tags.
            </span>
          )}
          <button
            type="button"
            disabled={!canSaveIdentity}
            onClick={() => void handleSaveIdentity()}
            className="px-3 py-1 bg-[#2675BF] text-white rounded-[3px] hover:bg-[#1E63A6] disabled:opacity-50 font-medium shrink-0"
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
      <div className="border border-[#D9D9D9] rounded-[2px] p-2.5 space-y-2 bg-[#FAFAFA]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#333333]">
            <KeyRound size={12} className="text-[#6E6E6E]" />
            <span>
              {existingCredential
                ? `Update credential (${existingCredential.host})`
                : "Add credential"}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <span className="text-[10px] text-[#8A8A8A]">Quick fill</span>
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
                title={`Fill host=${preset.host}`}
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
              onKeyDown={(e) => {
                if (e.key === "Enter" && canSave) {
                  e.preventDefault();
                  void handleSave();
                }
              }}
              placeholder="github.com or paste repo URL"
              className={`${INPUT_CLASS} font-mono`}
            />
            <span className={`block text-[10px] truncate ${hostStatusClass}`}>
              {hostStatusText}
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
              onKeyDown={(e) => {
                if (e.key === "Enter" && canSave) {
                  e.preventDefault();
                  void handleSave();
                }
              }}
              placeholder={activePreset?.usernamePlaceholder ?? "git"}
              className={`${INPUT_CLASS} font-mono`}
            />
            <span className="block text-[10px] text-[#8A8A8A] truncate">
              {activePreset?.usernameHint ?? "Account username for this host"}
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
                Create token on {activePreset.label}
                <ExternalLink size={9} />
              </button>
            )}
          </span>
          <div className="relative">
            <input
              ref={tokenRef}
              type={showToken ? "text" : "password"}
              value={token}
              onChange={(e) => {
                setToken(e.target.value);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && canSave) {
                  e.preventDefault();
                  void handleSave();
                }
              }}
              placeholder={activePreset?.tokenPlaceholder ?? "ghp_..."}
              autoComplete="off"
              className={`${INPUT_CLASS} font-mono pr-7`}
            />
            <button
              type="button"
              onClick={() => setShowToken((v) => !v)}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-[#787878] hover:text-[#000000] rounded-[2px]"
              title={showToken ? "Hide token" : "Show token"}
              aria-label={showToken ? "Hide token" : "Show token"}
            >
              {showToken ? <EyeOff size={12} /> : <Eye size={12} />}
            </button>
          </div>
        </label>
        {activePreset && (
          <div className="text-[10px] text-[#6E6E6E] bg-[#F2F7FC] border border-[#CFE0F0] rounded-[2px] px-2 py-1">
            Required scope: {activePreset.scopeHint} Copy the token immediately—most hosts show it only once.
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] text-[#8A8A8A]">
            Saving an existing host replaces its token.
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {hasFormContent && (
              <button
                type="button"
                onClick={handleClearForm}
                disabled={saving}
                className="px-2.5 py-1 bg-white border border-[#C4C4C4] text-[#333333] rounded-[3px] hover:bg-[#EAEAEA] disabled:opacity-50"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              disabled={!canSave}
              onClick={() => void handleSave()}
              className="px-3 py-1 bg-[#2675BF] text-white rounded-[3px] hover:bg-[#1E63A6] disabled:opacity-50 font-medium"
            >
              {saving
                ? existingCredential
                  ? "Updating…"
                  : "Saving…"
                : existingCredential
                  ? "Update"
                  : "Save"}
            </button>
          </div>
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
              <th className="py-1.5 px-1.5 w-20" />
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
                    <span className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleEditCredential(cred)}
                        className="p-0.5 text-[#787878] hover:text-[#2675BF] rounded-[2px] hover:bg-[#DFDFDF]"
                        title={`Edit credentials for ${cred.host}`}
                        aria-label={`Edit credentials for ${cred.host}`}
                      >
                        <Pencil size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(cred.host)}
                        className="p-0.5 text-[#787878] hover:text-[#C93B3B] rounded-[2px] hover:bg-[#DFDFDF]"
                        title={`Remove credentials for ${cred.host}`}
                        aria-label={`Remove credentials for ${cred.host}`}
                      >
                        <Trash2 size={11} />
                      </button>
                    </span>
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
        Tokens apply to <span className="font-mono">HTTPS</span> remotes for clone, fetch, pull, and push (
        <span className="font-mono">git@host:</span> SSH remotes use your system SSH agent). Changes take effect immediately without clicking OK or Apply.
      </p>
    </div>
  );
}
