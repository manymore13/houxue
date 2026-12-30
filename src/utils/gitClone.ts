export type CloneErrorCategory =
  | "cancelled"
  | "proxy"
  | "dns"
  | "network"
  | "tls"
  | "auth"
  | "notFound"
  | "branchNotFound"
  | "nonEmpty"
  | "unknown";

export const CLONE_STALL_THRESHOLD_MS = 15_000;

export function isCloneCancelledError(raw: string): boolean {
  const lower = raw.toLowerCase();
  return lower.includes("clone cancelled") || lower.includes("clone canceled");
}

export function classifyCloneError(raw: string): CloneErrorCategory {
  const lower = raw.toLowerCase();

  if (isCloneCancelledError(raw)) return "cancelled";
  if (lower.includes("目标目录非空") || lower.includes("already exists and is not an empty directory")) {
    return "nonEmpty";
  }
  if (
    lower.includes("could not resolve proxy") ||
    lower.includes("failed to connect to proxy") ||
    lower.includes("proxy connect") ||
    lower.includes("proxy authentication") ||
    lower.includes("received http code 407")
  ) {
    return "proxy";
  }
  if (
    lower.includes("could not resolve host") ||
    lower.includes("failed to resolve address") ||
    lower.includes("no such host") ||
    lower.includes("name or service not known") ||
    lower.includes("temporary failure in name resolution")
  ) {
    return "dns";
  }
  if (
    lower.includes("authentication failed") ||
    lower.includes("could not read username") ||
    lower.includes("could not read password") ||
    lower.includes("user interactivity") ||
    lower.includes("unable to get password") ||
    lower.includes("no access token stored") ||
    lower.includes("stored access token was rejected") ||
    lower.includes("401") ||
    lower.includes("403")
  ) {
    return "auth";
  }
  if (
    lower.includes("timed out") ||
    lower.includes("timeout") ||
    lower.includes("connection refused") ||
    lower.includes("failed to connect") ||
    lower.includes("network is unreachable") ||
    lower.includes("connection reset") ||
    lower.includes("connection was aborted") ||
    lower.includes("unexpected disconnect") ||
    lower.includes("early eof") ||
    lower.includes("empty reply") ||
    lower.includes("recv failure") ||
    lower.includes("ssl_connect")
  ) {
    return "network";
  }
  if (lower.includes("certificate") || lower.includes("ssl") || lower.includes("tls")) {
    return "tls";
  }
  if (
    lower.includes("repository not found") ||
    (lower.includes("repository") && lower.includes("not found")) ||
    lower.includes("404")
  ) {
    return "notFound";
  }
  if (
    lower.includes("couldn't find remote ref") ||
    (lower.includes("remote branch") && lower.includes("not found"))
  ) {
    return "branchNotFound";
  }

  return "unknown";
}

export function formatCloneBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatElapsedSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function isCloneStalled(
  elapsedSinceLastProgressMs: number,
  thresholdMs = CLONE_STALL_THRESHOLD_MS,
): boolean {
  return elapsedSinceLastProgressMs >= thresholdMs;
}
