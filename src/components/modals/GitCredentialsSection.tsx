import { useEffect, useState } from "react";
import { KeyRound, Trash2, UserCheck, X } from "lucide-react";
import { backend } from "../../services/backend";
import { useUiStore } from "../../stores/uiStore";
import type { GitCredentialSummary } from "../../types/models";

const INPUT_CLASS =
  "w-full px-2 py-1 border border-[#C4C4C4] rounded-[2px] bg-white text-[12px] focus:outline-none focus:border-[#2675BF]";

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
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#333333]">
          <KeyRound size={12} className="text-[#6E6E6E]" />
          <span>Add or overwrite</span>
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
              placeholder="github.com"
              className={`${INPUT_CLASS} font-mono`}
            />
          </label>
          <label className="space-y-0.5">
            <span className="block text-[11px] text-[#595959]">Username</span>
            <input
              type="text"
              value={username}
              spellCheck={false}
              onChange={(e) => {
                setUsername(e.target.value);
                setError(null);
              }}
              placeholder="git"
              className={`${INPUT_CLASS} font-mono`}
            />
          </label>
        </div>
        <label className="space-y-0.5 block">
          <span className="block text-[11px] text-[#595959]">
            Personal Access Token
          </span>
          <input
            type="password"
            value={token}
            onChange={(e) => {
              setToken(e.target.value);
              setError(null);
            }}
            placeholder="ghp_..."
            autoComplete="off"
            className={`${INPUT_CLASS} font-mono`}
          />
        </label>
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
        Tip: for GitHub use a fine-grained token with <span className="font-mono">repo</span>{" "}
        scope; for GitLab a <span className="font-mono">write_repository</span> token.
        Credentials take effect immediately — they are not part of OK / Apply.
      </p>
    </div>
  );
}
