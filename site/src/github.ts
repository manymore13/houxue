export type DetectedOS = "windows" | "macos" | "linux";

export interface ReleaseAssets {
  version: string;
  tagName: string;
  releaseUrl: string;
  windowsExe: string;
  macosDmg: string;
  linuxAppImage: string;
  linuxDeb: string;
  fromFallback: boolean;
}

const REPO_SLUG = "manymore13/houxue";
const CACHE_KEY = "houxue_gh_meta_v1";
const CACHE_TTL_MS = 10 * 60 * 1000;

export function detectOS(): DetectedOS {
  if (typeof navigator === "undefined") return "windows";
  const ua = `${navigator.userAgent} ${(navigator as { userAgentData?: { platform?: string } }).userAgentData?.platform ?? ""}`.toLowerCase();
  if (ua.includes("mac") || ua.includes("darwin")) return "macos";
  if (ua.includes("linux") && !ua.includes("android")) return "linux";
  return "windows";
}

export function buildFallbackAssets(fallbackVersion: string): ReleaseAssets {
  const cleanVer = fallbackVersion.replace(/^v/, "");
  const tagName = `v${cleanVer}`;
  const baseDownload = `https://github.com/${REPO_SLUG}/releases/download/${tagName}`;
  return {
    version: cleanVer,
    tagName,
    releaseUrl: `https://github.com/${REPO_SLUG}/releases/tag/${tagName}`,
    windowsExe: `${baseDownload}/Houxue-${cleanVer}-windows-x64-setup.exe`,
    macosDmg: `${baseDownload}/Houxue-${cleanVer}-macos-universal.dmg`,
    linuxAppImage: `${baseDownload}/Houxue-${cleanVer}-linux-x64.AppImage`,
    linuxDeb: `${baseDownload}/Houxue-${cleanVer}-linux-x64.deb`,
    fromFallback: true,
  };
}

interface CachedPayload {
  ts: number;
  data: ReleaseAssets;
}

function readCache(): ReleaseAssets | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedPayload;
    if (!parsed || typeof parsed.ts !== "number" || Date.now() - parsed.ts > CACHE_TTL_MS) {
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

function writeCache(data: ReleaseAssets): void {
  try {
    const payload: CachedPayload = { ts: Date.now(), data };
    sessionStorage.setItem(CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota/privacy errors
  }
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 4500): Promise<T | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/vnd.github+json" },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

interface GitHubAsset {
  name?: string;
  browser_download_url?: string;
}

interface GitHubReleaseResp {
  tag_name?: string;
  html_url?: string;
  assets?: GitHubAsset[];
}

export async function fetchGitHubMetadata(fallbackVersion: string): Promise<ReleaseAssets> {
  const cached = readCache();
  if (cached) return cached;

  const fallback = buildFallbackAssets(fallbackVersion);

  const release = await fetchJsonWithTimeout<GitHubReleaseResp>(
    `https://api.github.com/repos/${REPO_SLUG}/releases/latest`,
  );

  if (!release) {
    return fallback;
  }

  const tagName = release.tag_name || fallback.tagName;
  const cleanVer = tagName.replace(/^v/, "");
  const assets = release.assets ?? [];
  const findAsset = (suffix: string, defaultUrl: string) =>
    assets.find((a) => a.name?.endsWith(suffix))?.browser_download_url || defaultUrl;

  const fallbackForLatest = buildFallbackAssets(cleanVer);

  const result: ReleaseAssets = {
    version: cleanVer,
    tagName,
    releaseUrl: release.html_url || fallbackForLatest.releaseUrl,
    windowsExe: findAsset("windows-x64-setup.exe", fallbackForLatest.windowsExe),
    macosDmg: findAsset("macos-universal.dmg", fallbackForLatest.macosDmg),
    linuxAppImage: findAsset("linux-x64.AppImage", fallbackForLatest.linuxAppImage),
    linuxDeb: findAsset("linux-x64.deb", fallbackForLatest.linuxDeb),
    fromFallback: false,
  };

  writeCache(result);
  return result;
}
