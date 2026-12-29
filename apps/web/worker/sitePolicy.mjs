/**
 * Single source of truth for Komikumo Hub origins, SEO robots policies, CSP/security headers,
 * and prerendered public routes shared across `seo.ts`, `prerender.ts`, and `edge-worker.mjs`.
 */

export const SITE_ORIGIN = "https://komikumo.com";
export const DEFAULT_API_ORIGIN = "https://api.komikumo.com";
export const OG_IMAGE_ID = `${SITE_ORIGIN}/assets/og-card.png`;
export const OG_IMAGE_EN = `${SITE_ORIGIN}/assets/og-card-en.png`;
export const INDEX_ROBOTS = "index, follow, max-image-preview:large, max-snippet:-1";
export const NOINDEX_ROBOTS = "noindex, nofollow";

export const CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self' https:; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://account.glcode.id";

export const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
};

export const PUBLIC_STATIC_ROUTES = [
  { page: "download", path: "/download", label: "Unduh Komikumo" },
  { page: "docs", path: "/docs", label: "Panduan" },
  { page: "faq", path: "/faq", label: "FAQ" },
  { page: "lists", path: "/lists", label: "List bacaan" },
  { page: "creators", path: "/creators", label: "Komikumo Creators" },
  { page: "plugin-builder", path: "/plugin-builder", label: "Plugin Builder" },
  { page: "changelogs", path: "/changelogs", label: "Changelog" },
  { page: "support", path: "/support", label: "Dukung Komikumo" },
  { page: "privacy", path: "/privacy", label: "Kebijakan Privasi" },
];
