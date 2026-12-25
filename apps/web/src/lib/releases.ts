export const MIHON_SYNC_REPO = "glc-works/komikumo-android";
export const MSYNC_REPO = "glc-works/komikumo";
export const PRIMARY_WEB_READER_URL = "https://app.komikumo.com/";
export const LEGACY_WEB_READER_URL = "https://msync-app.glcode.id/";
export function resolveWebReaderUrl(hostname?: string): string {
  const host =
    hostname ?? (typeof window !== "undefined" ? window.location.hostname.toLowerCase() : "");
  return host === "msync.glcode.id" ? LEGACY_WEB_READER_URL : PRIMARY_WEB_READER_URL;
}
export const WEB_READER_URL = resolveWebReaderUrl();
export const OBTAINIUM_PRESET_URL = "https://komikumo.com/obtainium.json";
export const OBTAINIUM_MSYNC_PRESET_URL = "https://komikumo.com/obtainium-msync.json";
export const FALLBACK_TAG = "v0.21.3-sync.65";
export const FALLBACK_NIGHTLY_TAG = "r8462";
export const MSYNC_ANDROID_EXPERIMENTAL_TAG = "android-v0.9.17";
export const MSYNC_DESKTOP_FALLBACK_TAG = "desktop-v0.9.17";
export const MSYNC_ANDROID_EXPERIMENTAL_APK_URL = `https://github.com/${MSYNC_REPO}/releases/download/${MSYNC_ANDROID_EXPERIMENTAL_TAG}/msync-${MSYNC_ANDROID_EXPERIMENTAL_TAG}-full.apk`;
export const MSYNC_ANDROID_EXPERIMENTAL_STORE_APK_URL = `https://github.com/${MSYNC_REPO}/releases/download/${MSYNC_ANDROID_EXPERIMENTAL_TAG}/msync-${MSYNC_ANDROID_EXPERIMENTAL_TAG}-store.apk`;
export const MSYNC_ANDROID_EXPERIMENTAL_RELEASE_URL = `https://github.com/${MSYNC_REPO}/releases/tag/${MSYNC_ANDROID_EXPERIMENTAL_TAG}`;

export interface ReleaseAsset {
  name: string;
  size: number;
  browser_download_url: string;
}

export interface RecentReleaseEntry {
  tag_name: string;
  published_at: string;
  body: string;
}

export interface ReleaseFeed {
  channel: "stable" | "nightly";
  tag_name: string;
  name: string;
  published_at: string;
  body: string;
  html_url: string;
  assets: ReleaseAsset[];
  recent_releases?: RecentReleaseEntry[];
}

export interface MsyncReleaseSummary {
  androidTag: string;
  androidFullApkUrl: string;
  androidStoreApkUrl: string;
  androidReleaseUrl: string;
  desktopTag: string;
  desktopReleaseUrl: string;
}

export interface ApkVariants {
  arm64: ReleaseAsset;
  universal: ReleaseAsset;
  armeabi: ReleaseAsset;
  cleanArm64: ReleaseAsset | null;
  nogmsArm64: ReleaseAsset | null;
}

export const FALLBACK_MSYNC_RELEASES: MsyncReleaseSummary = {
  androidTag: MSYNC_ANDROID_EXPERIMENTAL_TAG,
  androidFullApkUrl: MSYNC_ANDROID_EXPERIMENTAL_APK_URL,
  androidStoreApkUrl: MSYNC_ANDROID_EXPERIMENTAL_STORE_APK_URL,
  androidReleaseUrl: MSYNC_ANDROID_EXPERIMENTAL_RELEASE_URL,
  desktopTag: MSYNC_DESKTOP_FALLBACK_TAG,
  desktopReleaseUrl: `https://github.com/${MSYNC_REPO}/releases/tag/${MSYNC_DESKTOP_FALLBACK_TAG}`,
};

function fallbackAsset(suffix: string, tag = FALLBACK_TAG): ReleaseAsset {
  const name = `mihon-sync-${tag}-${suffix}.apk`;
  return {
    name,
    size: 0,
    browser_download_url: `https://github.com/${MIHON_SYNC_REPO}/releases/download/${tag}/${name}`,
  };
}

export const FALLBACK_STABLE_FEED: ReleaseFeed = {
  channel: "stable",
  tag_name: FALLBACK_TAG,
  name: `Komikumo ${FALLBACK_TAG}`,
  published_at: "2026-12-25T09:44:00Z",
  html_url: `https://github.com/${MIHON_SYNC_REPO}/releases/tag/${FALLBACK_TAG}`,
  body: [
    "- Native GL Drive App REST API (/api/drive/app/v1/*) sync with automatic WebDAV fallback and transient retry backoff",
    "- Dynamic 8-preset Komikumo launcher icon switcher & distinct Stable, Nightly, and Exp icons",
    "- Cross-device installed Portable Plugin sync with SHA-256 verified auto-install & NSFW vault isolation",
    "- Verified Android App Links (komikumo.com/oauth/callback), in-reader Chapter Comments, and FOSS Clean / No-GMS builds",
  ].join("\n"),
  assets: [
    fallbackAsset("arm64-v8a"),
    fallbackAsset("universal"),
    fallbackAsset("armeabi-v7a"),
    fallbackAsset("clean_arm64-v8a"),
    fallbackAsset("nogms_arm64-v8a"),
  ],
  recent_releases: [
    {
      tag_name: FALLBACK_TAG,
      published_at: "2026-12-25T09:44:00Z",
      body: [
        "- Native GL Drive App REST API (/api/drive/app/v1/*) sync with automatic 404/405 WebDAV fallback and bounded retry backoff",
        "- Distinct Komikumo Stable, Nightly, and Exp icons plus 8-preset app icon switcher",
      ].join("\n"),
    },
    {
      tag_name: "v0.21.3-sync.62",
      published_at: "2026-12-17T01:07:54Z",
      body: [
        "- Cross-device installed Portable Plugin sync (`portableInstalledPlugins`) with SHA-256 verified auto-install, repo anchoring, and LWW uninstall tombstones",
        "- Scoped GLC Drive sync parity with Komikumo Web PWA",
      ].join("\n"),
    },
    {
      tag_name: "v0.21.3-sync.53",
      published_at: "2026-12-13T00:00:00Z",
      body: [
        "- Verified Android App Links (`komikumo.com/oauth/callback`) backed by Digital Asset Links",
        "- Folder-scoped `drive.app` OAuth for safe third-party forks & 3-layer fork guardrail",
        "- Full side-by-side install (`id.glcode.mihonsync`) with Standard, Clean, and No-GMS APKs",
      ].join("\n"),
    },
    {
      tag_name: "v0.21.3-sync.52",
      published_at: "2026-12-12T00:00:00Z",
      body: [
        "- In-reader Chapter Comments & Social v2 integration",
        "- Zero-PII Umami analytics with an off switch & IzzyOnDroid reproducible FOSS build prep",
      ].join("\n"),
    },
  ],
};

export const FALLBACK_NIGHTLY_FEED: ReleaseFeed = {
  channel: "nightly",
  tag_name: FALLBACK_NIGHTLY_TAG,
  name: `Komikumo Nightly ${FALLBACK_NIGHTLY_TAG}`,
  published_at: "2026-12-18T08:55:59Z",
  html_url: `https://github.com/${MIHON_SYNC_REPO}/releases/tag/${FALLBACK_NIGHTLY_TAG}`,
  body: `Komikumo nightly (${FALLBACK_NIGHTLY_TAG}) — package id.glcode.mihonsync.debug (side-by-side with stable).`,
  assets: [
    fallbackAsset("arm64-v8a", FALLBACK_NIGHTLY_TAG),
    fallbackAsset("universal", FALLBACK_NIGHTLY_TAG),
    fallbackAsset("armeabi-v7a", FALLBACK_NIGHTLY_TAG),
  ],
};

export function pickApkVariants(feed: ReleaseFeed): ApkVariants {
  const tag = feed.tag_name || (feed.channel === "nightly" ? FALLBACK_NIGHTLY_TAG : FALLBACK_TAG);
  const findRequired = (
    predicate: (name: string) => boolean,
    fallbackSuffix: string,
  ): ReleaseAsset => {
    const match = feed.assets.find((a) => predicate(a.name.toLowerCase()));
    return match || fallbackAsset(fallbackSuffix, tag);
  };
  const findOptional = (
    predicate: (name: string) => boolean,
    fallbackSuffix: string,
  ): ReleaseAsset | null => {
    const match = feed.assets.find((a) => predicate(a.name.toLowerCase()));
    if (match) return match;
    return feed.channel === "nightly" ? null : fallbackAsset(fallbackSuffix, tag);
  };

  return {
    arm64: findRequired(
      (n) => n.endsWith("-arm64-v8a.apk") && !n.includes("clean_") && !n.includes("nogms_"),
      "arm64-v8a",
    ),
    universal: findRequired(
      (n) => n.endsWith("-universal.apk") && !n.includes("clean_") && !n.includes("nogms_"),
      "universal",
    ),
    armeabi: findRequired(
      (n) => n.endsWith("-armeabi-v7a.apk") && !n.includes("clean_") && !n.includes("nogms_"),
      "armeabi-v7a",
    ),
    cleanArm64: findOptional((n) => n.includes("clean_arm64-v8a.apk"), "clean_arm64-v8a"),
    nogmsArm64: findOptional((n) => n.includes("nogms_arm64-v8a.apk"), "nogms_arm64-v8a"),
  };
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

interface GitHubReleaseApiItem {
  tag_name?: string;
  name?: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string;
  body?: string;
  html_url?: string;
  assets?: Array<{
    name?: string;
    size?: number;
    browser_download_url?: string;
    download_count?: number;
  }>;
}

function normalizeAssets(raw?: GitHubReleaseApiItem["assets"]): ReleaseAsset[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((a): a is { name: string; size?: number; browser_download_url: string } =>
      Boolean(a?.name && a?.browser_download_url),
    )
    .map((a) => ({
      name: a.name,
      size: typeof a.size === "number" ? a.size : 0,
      browser_download_url: a.browser_download_url,
    }));
}

export function selectChannelFeedFromGitHubReleases(
  items: GitHubReleaseApiItem[],
  channel: "stable" | "nightly",
): ReleaseFeed | null {
  const published = items.filter(
    (item) => !item.draft && item.tag_name && item.tag_name !== "update-feed",
  );
  const matching =
    channel === "nightly"
      ? published.filter((item) => Boolean(item.prerelease) && /^r\d+/i.test(item.tag_name || ""))
      : published.filter((item) => !item.prerelease);
  const latest = matching[0];
  if (!latest?.tag_name) return null;

  return {
    channel,
    tag_name: latest.tag_name,
    name: latest.name || `Komikumo ${latest.tag_name}`,
    published_at: latest.published_at || "",
    body: latest.body || "",
    html_url:
      latest.html_url || `https://github.com/${MIHON_SYNC_REPO}/releases/tag/${latest.tag_name}`,
    assets: normalizeAssets(latest.assets),
    recent_releases: matching.slice(0, 5).map((rel) => ({
      tag_name: rel.tag_name || "",
      published_at: rel.published_at || "",
      body: rel.body || "",
    })),
  };
}

export async function fetchReleaseFeed(
  channel: "stable" | "nightly",
  signal?: AbortSignal,
): Promise<ReleaseFeed> {
  // Use GitHub REST API (supports CORS in browsers; github.com/releases/download redirects block CORS).
  const apiUrl = `https://api.github.com/repos/${MIHON_SYNC_REPO}/releases?per_page=20`;
  const res = await fetch(apiUrl, {
    signal,
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!res.ok) throw new Error(`GitHub API HTTP ${res.status}`);
  const items = (await res.json()) as GitHubReleaseApiItem[];
  if (!Array.isArray(items)) throw new Error("Invalid GitHub releases response");
  const selected = selectChannelFeedFromGitHubReleases(items, channel);
  if (!selected) throw new Error(`No ${channel} release found`);
  return selected;
}

export async function fetchMsyncReleases(signal?: AbortSignal): Promise<MsyncReleaseSummary> {
  const apiUrl = `https://api.github.com/repos/${MSYNC_REPO}/releases?per_page=20`;
  const res = await fetch(apiUrl, {
    signal,
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!res.ok) throw new Error(`GitHub API HTTP ${res.status}`);
  const items = (await res.json()) as GitHubReleaseApiItem[];
  if (!Array.isArray(items)) throw new Error("Invalid Komikumo releases response");
  const published = items.filter((item) => !item.draft && item.tag_name);
  const androidRel = published.find((item) => (item.tag_name || "").startsWith("android-v"));
  const desktopRel = published.find((item) => (item.tag_name || "").startsWith("desktop-v"));

  const androidTag = androidRel?.tag_name || FALLBACK_MSYNC_RELEASES.androidTag;
  const androidAssets = normalizeAssets(androidRel?.assets);
  const fullApk = androidAssets.find((a) => a.name.endsWith("-full.apk"));
  const storeApk = androidAssets.find((a) => a.name.endsWith("-store.apk"));
  const desktopTag = desktopRel?.tag_name || FALLBACK_MSYNC_RELEASES.desktopTag;

  return {
    androidTag,
    androidFullApkUrl:
      fullApk?.browser_download_url ||
      `https://github.com/${MSYNC_REPO}/releases/download/${androidTag}/msync-${androidTag}-full.apk`,
    androidStoreApkUrl:
      storeApk?.browser_download_url ||
      `https://github.com/${MSYNC_REPO}/releases/download/${androidTag}/msync-${androidTag}-store.apk`,
    androidReleaseUrl:
      androidRel?.html_url || `https://github.com/${MSYNC_REPO}/releases/tag/${androidTag}`,
    desktopTag,
    desktopReleaseUrl:
      desktopRel?.html_url || `https://github.com/${MSYNC_REPO}/releases/tag/${desktopTag}`,
  };
}

export type DownloadChannel = "stable" | "nightly" | "experimental" | "desktop";

export interface ReleaseDownloads {
  channel: DownloadChannel;
  tag: string;
  publishedAt: string;
  downloads: number;
}

export interface DownloadSummary {
  channels: Array<{ channel: DownloadChannel; downloads: number }>;
  recent: ReleaseDownloads[];
  /** True when a repository could not be read, so the totals are too low. */
  incomplete: boolean;
}

// Only files people install; skips update manifests, checksums, and signatures.
const INSTALLER_RE = /\.(apk|exe|msi|dmg|appimage|deb|rpm)$/i;
const GITHUB_RELEASES_PER_PAGE = 100;
const GITHUB_RELEASES_MAX_PAGES = 10;

function downloadChannelOf(repo: string, item: GitHubReleaseApiItem): DownloadChannel | null {
  const tag = item.tag_name || "";
  if (repo === MSYNC_REPO) {
    if (tag.startsWith("android-v")) return "experimental";
    return tag.startsWith("desktop-v") ? "desktop" : null;
  }
  if (tag === "update-feed") return null;
  return item.prerelease ? "nightly" : "stable";
}

export function toReleaseDownloads(
  repo: string,
  items: GitHubReleaseApiItem[],
): ReleaseDownloads[] {
  return items.flatMap((item) => {
    const channel = item.draft ? null : downloadChannelOf(repo, item);
    if (!channel) return [];
    const downloads = (item.assets ?? [])
      .filter((a) => INSTALLER_RE.test(a.name ?? ""))
      .reduce((sum, a) => sum + (a.download_count ?? 0), 0);
    return [{ channel, tag: item.tag_name || "", publishedAt: item.published_at || "", downloads }];
  });
}

async function fetchRepoDownloads(repo: string, signal?: AbortSignal): Promise<ReleaseDownloads[]> {
  const all: GitHubReleaseApiItem[] = [];
  for (let page = 1; page <= GITHUB_RELEASES_MAX_PAGES; page += 1) {
    const res = await fetch(
      `https://api.github.com/repos/${repo}/releases?per_page=${GITHUB_RELEASES_PER_PAGE}&page=${page}`,
      { signal, headers: { Accept: "application/vnd.github+json" } },
    );
    if (!res.ok) throw new Error(`GitHub API HTTP ${res.status}`);
    const items = (await res.json()) as GitHubReleaseApiItem[];
    all.push(...items);
    if (items.length < GITHUB_RELEASES_PER_PAGE) break;
  }
  return toReleaseDownloads(repo, all);
}

export async function fetchDownloadSummary(signal?: AbortSignal): Promise<DownloadSummary> {
  const results = await Promise.allSettled(
    [MIHON_SYNC_REPO, MSYNC_REPO].map((repo) => fetchRepoDownloads(repo, signal)),
  );
  const loaded = results.filter((r) => r.status === "fulfilled").map((r) => r.value);
  if (loaded.length === 0) throw new Error("GitHub releases unavailable");
  const releases = loaded.flat();

  const totals = new Map<DownloadChannel, number>();
  for (const r of releases) totals.set(r.channel, (totals.get(r.channel) ?? 0) + r.downloads);
  return {
    channels: [...totals].map(([channel, downloads]) => ({ channel, downloads })),
    recent: releases.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, 12),
    incomplete: loaded.length < results.length,
  };
}
