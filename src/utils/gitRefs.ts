export type CommitRefKind = "head" | "local" | "remote" | "tag";

export interface CommitRefItem {
  label: string;
  kind: CommitRefKind;
}

export interface CompactCommitRefs {
  icons: CommitRefItem[];
  label: string;
}

export interface ParseCommitRefsOptions {
  localBranches?: ReadonlySet<string>;
  remoteBranches?: ReadonlySet<string>;
}

const KIND_ORDER: Record<CommitRefKind, number> = {
  head: 0,
  local: 1,
  remote: 2,
  tag: 3,
};

function isRemoteSymbolicHead(item: string): boolean {
  // Matches `origin/HEAD`, `upstream/HEAD`, or `origin/HEAD -> origin/main`
  const left = item.includes(" -> ") ? item.split(" -> ")[0].trim() : item;
  return /^[^/\s]+\/HEAD$/.test(left);
}

function classifyBranchRef(
  name: string,
  options?: ParseCommitRefsOptions,
): "local" | "remote" {
  if (options?.localBranches?.has(name)) return "local";
  if (options?.remoteBranches?.has(name)) return "remote";
  // Fallback when branch metadata is not yet loaded: only treat common remote
  // prefixes as remote so local slash-branches like `feat/mobile-platform` stay local.
  if (/^(origin|upstream)\//.test(name)) return "remote";
  return "local";
}

/**
 * Parses `git log --pretty=%D` decoration strings into ordered IntelliJ-style ref items:
 * HEAD (yellow) -> local branches (green) -> remote branches (purple) -> tags (gray).
 * Remote symbolic HEAD pointers such as `origin/HEAD` are omitted.
 */
export function parseCommitRefs(
  refs?: string,
  options?: ParseCommitRefsOptions,
): CommitRefItem[] {
  if (!refs) return [];

  const result: CommitRefItem[] = [];
  const seen = new Set<string>();

  const pushUnique = (item: CommitRefItem) => {
    const key = `${item.kind}:${item.label}`;
    if (!item.label || seen.has(key)) return;
    seen.add(key);
    result.push(item);
  };

  for (const rawPart of refs.split(",")) {
    const item = rawPart.trim();
    if (!item || isRemoteSymbolicHead(item)) continue;

    if (item.startsWith("HEAD -> ")) {
      const target = item.slice("HEAD -> ".length).trim();
      pushUnique({ label: "HEAD", kind: "head" });
      if (target) {
        pushUnique({ label: target, kind: "local" });
      }
    } else if (item === "HEAD") {
      pushUnique({ label: "HEAD", kind: "head" });
    } else if (item.startsWith("tag: ")) {
      const tagName = item.slice("tag: ".length).trim();
      if (tagName) {
        pushUnique({ label: tagName, kind: "tag" });
      }
    } else {
      pushUnique({ label: item, kind: classifyBranchRef(item, options) });
    }
  }

  return result.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
}

/**
 * Formats parsed commit refs into IntelliJ IDEA's compact commit-row presentation:
 * overlapping colored tag icons + compact text (e.g. `origin & main` when `main` and
 * `origin/main` point to the same commit, omitting redundant `HEAD` from the text).
 */
export function compactCommitRefs(refs: CommitRefItem[]): CompactCommitRefs {
  if (refs.length === 0) {
    return { icons: [], label: "" };
  }

  const locals = refs.filter((r) => r.kind === "local");
  const remotes = refs.filter((r) => r.kind === "remote");
  const tags = refs.filter((r) => r.kind === "tag");

  const consumedRemotes = new Set<string>();
  const labels: string[] = [];

  for (const local of locals) {
    const matchedRemotePrefixes: string[] = [];
    for (const remote of remotes) {
      const slashIdx = remote.label.indexOf("/");
      if (slashIdx <= 0) continue;
      const remoteName = remote.label.slice(0, slashIdx);
      const remoteBranch = remote.label.slice(slashIdx + 1);
      if (remoteBranch === local.label) {
        matchedRemotePrefixes.push(remoteName);
        consumedRemotes.add(remote.label);
      }
    }
    if (matchedRemotePrefixes.length > 0) {
      labels.push(`${matchedRemotePrefixes.join(", ")} & ${local.label}`);
    } else {
      labels.push(local.label);
    }
  }

  for (const remote of remotes) {
    if (!consumedRemotes.has(remote.label)) {
      labels.push(remote.label);
    }
  }

  for (const tag of tags) {
    labels.push(tag.label);
  }

  // Detached HEAD with no branch/tag on the commit
  if (labels.length === 0 && refs.some((r) => r.kind === "head")) {
    labels.push("HEAD");
  }

  return {
    icons: refs,
    label: labels.join(", "),
  };
}

/**
 * Formats a commit hash to IntelliJ IDEA's 8-character short hash.
 */
export function formatIdeaShortHash(hash: string, fallbackShortHash?: string): string {
  const clean = hash.trim();
  if (clean.length >= 8) return clean.slice(0, 8);
  return fallbackShortHash?.trim() || clean;
}
