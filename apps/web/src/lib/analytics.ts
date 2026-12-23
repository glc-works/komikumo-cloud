export const UMAMI_ORIGIN = "https://analytics.glcode.id";

/** Hosts that count as real traffic; Pages previews and local builds are ignored by the tracker. */
export const TRACKED_HOSTS = ["komikumo.com", "www.komikumo.com", "msync.glcode.id"] as const;

const WEBSITE_ID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const RELEASE_ASSET_PATTERN = /^\/glc-works\/([^/]+)\/releases\/download\/([^/]+)\/([^/]+)$/;

export interface DownloadEvent {
  [key: string]: string;
  repo: string;
  tag: string;
  file: string;
}

interface UmamiTracker {
  track(name: string, data: Record<string, string>): unknown;
}

/** Describes a click on one of our GitHub release files, or null for any other link. */
export function parseDownloadUrl(href: string): DownloadEvent | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.origin !== "https://github.com") return null;
  const match = RELEASE_ASSET_PATTERN.exec(url.pathname);
  return match ? { repo: match[1], tag: match[2], file: match[3] } : null;
}

/**
 * Loads the cookie-free Umami tracker and counts release downloads.
 *
 * Does nothing without a valid website ID, so forks and local builds send no data. Query strings
 * and hashes are left out because the sign-in redirect carries an OAuth code in the URL.
 */
export function initAnalytics(websiteId: string | undefined, doc: Document = document): boolean {
  const id = websiteId?.trim() ?? "";
  if (!WEBSITE_ID_PATTERN.test(id)) return false;

  const script = doc.createElement("script");
  script.defer = true;
  script.src = `${UMAMI_ORIGIN}/script.js`;
  script.setAttribute("data-website-id", id);
  script.setAttribute("data-domains", TRACKED_HOSTS.join(","));
  script.setAttribute("data-exclude-search", "true");
  script.setAttribute("data-exclude-hash", "true");
  script.setAttribute("data-do-not-track", "true");
  doc.head.appendChild(script);

  // Umami's own data-umami-event links wait for the tracker before navigating, which would hold up
  // a download whenever the analytics server is slow. This listener never blocks the click.
  doc.addEventListener("click", (event) => {
    const target = event.target as Element | null;
    const link = target?.closest?.("a[href]") as HTMLAnchorElement | null | undefined;
    const download = link ? parseDownloadUrl(link.href) : null;
    if (!download) return;
    const umami = (globalThis as { umami?: UmamiTracker }).umami;
    umami?.track("download", download);
  });
  return true;
}
