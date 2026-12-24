export type PageRoute =
  | "community"
  | "library"
  | "lists"
  | "creators"
  | "download"
  | "plugin-builder"
  | "docs"
  | "faq"
  | "changelogs"
  | "support"
  | "privacy"
  | "admin";

export interface ParsedRoute {
  page: PageRoute;
  workId: string | null;
  creatorSlug?: string | null;
  listSlug?: string | null;
  hash: string;
}

/**
 * Maps browser pathname + hash to unified Hub routes, preserving compatibility
 * with legacy `.html` paths and in-app Komikumo deep-link anchors
 * (`#guide`, `#migrate`, `#privacy`, `#faq`).
 */
export function parseRoute(pathname: string, hash = ""): ParsedRoute {
  const cleanHash = hash.replace(/^#/, "").trim().toLowerCase();
  const normalized = pathname.replace(/\/+$/, "") || "/";

  if (normalized === "/library" || normalized === "/library.html") {
    return { page: "library", workId: null, hash: cleanHash };
  }
  if (normalized === "/admin") {
    return { page: "admin", workId: null, hash: cleanHash };
  }
  if (normalized === "/lists" || normalized === "/lists.html") {
    return { page: "lists", workId: null, listSlug: null, hash: cleanHash };
  }
  const listMatch = normalized.match(/^\/(?:l|lists)\/([^/]+)$/);
  if (listMatch) {
    return {
      page: "lists",
      workId: null,
      listSlug: decodeURIComponent(listMatch[1]),
      hash: cleanHash,
    };
  }
  if (normalized === "/creators" || normalized === "/creators.html") {
    return { page: "creators", workId: null, creatorSlug: null, hash: cleanHash };
  }
  const creatorMatch = normalized.match(/^\/creators\/([^/]+)$/);
  if (creatorMatch) {
    return {
      page: "creators",
      workId: null,
      creatorSlug: decodeURIComponent(creatorMatch[1]),
      hash: cleanHash,
    };
  }
  if (normalized === "/download" || normalized === "/download.html") {
    return { page: "download", workId: null, hash: cleanHash };
  }
  if (
    normalized === "/plugin-builder" ||
    normalized === "/plugin-builder.html" ||
    normalized === "/plugins" ||
    normalized === "/plugins.html"
  ) {
    return { page: "plugin-builder", workId: null, hash: cleanHash };
  }
  if (normalized === "/docs" || normalized === "/docs.html") {
    // Stable and nightly Android builds link to `/docs#privacy` as their privacy policy.
    if (cleanHash === "privacy") {
      return { page: "privacy", workId: null, hash: cleanHash };
    }
    return { page: "docs", workId: null, hash: cleanHash };
  }
  if (normalized === "/faq" || normalized === "/faq.html") {
    return { page: "faq", workId: null, hash: cleanHash };
  }
  if (normalized === "/changelogs" || normalized === "/changelogs.html") {
    return { page: "changelogs", workId: null, hash: cleanHash };
  }
  if (
    normalized === "/support" ||
    normalized === "/support.html" ||
    normalized === "/donate" ||
    normalized === "/donate.html"
  ) {
    return { page: "support", workId: null, hash: cleanHash };
  }
  if (normalized === "/privacy" || normalized === "/privacy.html") {
    return { page: "privacy", workId: null, hash: cleanHash };
  }

  const workMatch = normalized.match(/^\/work\/([^/]+)$/);
  if (workMatch) {
    return {
      page: "community",
      workId: decodeURIComponent(workMatch[1]),
      hash: cleanHash,
    };
  }

  // In-app Android links from older Komikumo builds point to `/#guide`, `/#migrate`, `/#faq`, `/#privacy`
  if (normalized === "/") {
    if (cleanHash === "faq") {
      return { page: "faq", workId: null, hash: cleanHash };
    }
    if (cleanHash === "support" || cleanHash === "donate") {
      return { page: "support", workId: null, hash: cleanHash };
    }
    if (cleanHash === "privacy") {
      return { page: "privacy", workId: null, hash: cleanHash };
    }
    if (cleanHash === "guide" || cleanHash === "migrate" || cleanHash === "getting-started") {
      return { page: "docs", workId: null, hash: cleanHash };
    }
  }

  return { page: "community", workId: null, hash: cleanHash };
}

export function routeToPath(
  page: PageRoute,
  workId?: string | null,
  creatorSlug?: string | null,
  listSlug?: string | null,
): string {
  if (page === "community") {
    return workId ? `/work/${encodeURIComponent(workId)}` : "/";
  }
  if (page === "creators") {
    return creatorSlug ? `/creators/${encodeURIComponent(creatorSlug)}` : "/creators";
  }
  if (page === "lists") {
    return listSlug ? `/l/${encodeURIComponent(listSlug)}` : "/lists";
  }
  return `/${page}`;
}
