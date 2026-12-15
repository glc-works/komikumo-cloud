export const MIHON_SYNC_REPO = "glc-works/mihon-sync";
export const MSYNC_REPO = "glc-works/msync";
export const WEB_READER_URL = "https://msync-app.glcode.id/";
export const OBTAINIUM_PRESET_URL = "https://msync.glcode.id/obtainium.json";
export const OBTAINIUM_MSYNC_PRESET_URL = "https://msync.glcode.id/obtainium-msync.json";
export const FALLBACK_TAG = "v0.21.3-sync.54";
export const MSYNC_ANDROID_EXPERIMENTAL_TAG = "android-v0.8.1";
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

export interface ApkVariants {
  arm64: ReleaseAsset;
  universal: ReleaseAsset;
  armeabi: ReleaseAsset;
  cleanArm64: ReleaseAsset;
  nogmsArm64: ReleaseAsset;
}

function fallbackAsset(suffix: string): ReleaseAsset {
  const name = `mihon-sync-${FALLBACK_TAG}-${suffix}.apk`;
  return {
    name,
    size: 0,
    browser_download_url: `https://github.com/${MIHON_SYNC_REPO}/releases/download/${FALLBACK_TAG}/${name}`,
  };
}

export const FALLBACK_STABLE_FEED: ReleaseFeed = {
  channel: "stable",
  tag_name: FALLBACK_TAG,
  name: `Mihon Sync ${FALLBACK_TAG}`,
  published_at: "2026-12-13T18:35:00Z",
  html_url: `https://github.com/${MIHON_SYNC_REPO}/releases/tag/${FALLBACK_TAG}`,
  body: [
    "- Cross-device installed Portable Plugin sync with SHA-256 verified auto-install & NSFW vault isolation (full parity with MSync Web PWA)",
    "- Verified Android App Links (msync.glcode.id/oauth/callback) & folder-scoped drive.app OAuth",
    "- In-reader Chapter Comments, Social v2 & zero-PII telemetry toggle",
    "- 1-tap Free GLC ID signup (500 MB Drive/Mail) & FOSS Clean / No-GMS builds",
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
      published_at: "2026-12-13T18:35:00Z",
      body: [
        "- Cross-device installed Portable Plugin sync (`portableInstalledPlugins`) with SHA-256 verified auto-install, repo anchoring, and LWW uninstall tombstones",
        "- Scoped GLC Drive WebDAV prefix sync parity with MSync Web PWA",
      ].join("\n"),
    },
    {
      tag_name: "v0.21.3-sync.53",
      published_at: "2026-12-13T00:00:00Z",
      body: [
        "- Verified Android App Links (`msync.glcode.id/oauth/callback`) backed by Digital Asset Links",
        "- Folder-scoped `drive.app` OAuth for safe third-party forks & 3-layer fork guardrail",
        "- Full side-by-side install (`id.glcode.mihonsync`) with Standard, Clean, and No-GMS APKs",
      ].join("\n"),
    },
    {
      tag_name: "v0.21.3-sync.52",
      published_at: "2026-12-12T00:00:00Z",
      body: [
        "- In-reader Chapter Comments & Social v2 integration",
        "- Zero-PII opt-in Umami analytics & IzzyOnDroid reproducible FOSS build prep",
      ].join("\n"),
    },
  ],
};

export function pickApkVariants(feed: ReleaseFeed): ApkVariants {
  const find = (predicate: (name: string) => boolean, fallbackSuffix: string): ReleaseAsset => {
    const match = feed.assets.find((a) => predicate(a.name.toLowerCase()));
    return match || fallbackAsset(fallbackSuffix);
  };

  return {
    arm64: find(
      (n) => n.endsWith("-arm64-v8a.apk") && !n.includes("clean_") && !n.includes("nogms_"),
      "arm64-v8a",
    ),
    universal: find(
      (n) => n.endsWith("-universal.apk") && !n.includes("clean_") && !n.includes("nogms_"),
      "universal",
    ),
    armeabi: find(
      (n) => n.endsWith("-armeabi-v7a.apk") && !n.includes("clean_") && !n.includes("nogms_"),
      "armeabi-v7a",
    ),
    cleanArm64: find((n) => n.includes("clean_arm64-v8a.apk"), "clean_arm64-v8a"),
    nogmsArm64: find((n) => n.includes("nogms_arm64-v8a.apk"), "nogms_arm64-v8a"),
  };
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export async function fetchReleaseFeed(
  channel: "stable" | "nightly",
  signal?: AbortSignal,
): Promise<ReleaseFeed> {
  const feedUrl = `https://github.com/${MIHON_SYNC_REPO}/releases/download/update-feed/${channel}.json`;
  const res = await fetch(feedUrl, { signal });
  if (!res.ok) throw new Error(`Feed HTTP ${res.status}`);
  const data = (await res.json()) as ReleaseFeed;
  if (!data || !data.tag_name || !Array.isArray(data.assets)) {
    throw new Error("Invalid release feed");
  }
  return data;
}
