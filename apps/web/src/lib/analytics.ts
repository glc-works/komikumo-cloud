import { type PageRoute, routeToPath } from "./routing.ts";

export const UMAMI_ORIGIN = "https://analytics.glcode.id";

/** Hosts that count as real traffic; Pages previews and local builds send nothing. */
export const TRACKED_HOSTS = ["komikumo.com", "www.komikumo.com", "msync.glcode.id"] as const;

const WEBSITE_ID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const RELEASE_ASSET_PATTERN = /^\/glc-works\/([^/]+)\/releases\/download\/([^/]+)\/([^/]+)$/;

export interface DownloadEvent {
  [key: string]: string;
  repo: string;
  tag: string;
  file: string;
}

export interface AnalyticsEnvironment {
  hostname: string;
  nav: {
    language?: string;
    doNotTrack?: string | null;
    globalPrivacyControl?: boolean;
  };
  fetchFn: (url: string, init: RequestInit) => Promise<unknown>;
}

export interface Analytics {
  countPage(path: string): void;
  countDownload(href: string): void;
}

const DISABLED: Analytics = { countPage: () => {}, countDownload: () => {} };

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
 * The fixed page name that is counted, or null for pages that are never counted. It leaves out
 * which title, list or creator is open, so a count can't tell what someone reads.
 */
export function countedPath(page: PageRoute, detail: { work: boolean; list: boolean }) {
  if (page === "admin") return null;
  if (page === "community" && detail.work) return "/work";
  if (page === "lists" && detail.list) return "/l";
  return routeToPath(page);
}

/**
 * Cookie-free counting of page views and release downloads with our own Umami server.
 *
 * Umami's `script.js` is not used, because it reports the address and title of the page, and those
 * name the work or list being viewed. Nothing is sent without a valid website ID, on other hosts, or
 * when the browser asks not to be tracked.
 */
export function createAnalytics(
  websiteId: string | undefined,
  { hostname, nav, fetchFn }: AnalyticsEnvironment,
): Analytics {
  const website = websiteId?.trim() ?? "";
  if (!WEBSITE_ID_PATTERN.test(website)) return DISABLED;
  if (!(TRACKED_HOSTS as readonly string[]).includes(hostname)) return DISABLED;

  let currentPath = "/";

  function send(event: Record<string, unknown>) {
    if (nav.globalPrivacyControl === true || nav.doNotTrack === "1") return;
    const language = (nav.language ?? "").slice(0, 16);
    try {
      fetchFn(`${UMAMI_ORIGIN}/api/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "event",
          payload: { website, hostname, language, url: currentPath, ...event },
        }),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        keepalive: true,
      }).catch(() => {});
    } catch {
      // Counting must never get in the way of the page or of a download.
    }
  }

  return {
    countPage(path) {
      currentPath = path;
      send({});
    },
    countDownload(href) {
      const download = parseDownloadUrl(href);
      if (download) send({ name: "download", data: download });
    },
  };
}

let analytics = DISABLED;

export function initAnalytics(websiteId: string | undefined): void {
  analytics = createAnalytics(websiteId, {
    hostname: window.location.hostname,
    nav: navigator,
    fetchFn: (url, init) => fetch(url, init),
  });
  document.addEventListener("click", (event) => {
    const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
    if (link) analytics.countDownload(link.href);
  });
}

export function countPage(path: string | null): void {
  if (path) analytics.countPage(path);
}
