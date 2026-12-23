import { FAQ_ITEMS } from "./faqData.ts";
import { HELP_TOPICS } from "./helpTopics.ts";
import { PRIVACY_INTRO, PRIVACY_SECTIONS } from "./privacyPolicy.ts";
import { type PageRoute, routeToPath } from "./routing.ts";
import { buildRouteSeo, type RouteSeoMetadata, SITE_ORIGIN } from "./seo.ts";

/** Public routes that get their own HTML file at build time, with the link text used for them. */
export const PRERENDERED_PAGES: ReadonlyArray<{ page: PageRoute; label: string }> = [
  { page: "download", label: "Unduh Komikumo" },
  { page: "docs", label: "Panduan" },
  { page: "faq", label: "FAQ" },
  { page: "lists", label: "List bacaan" },
  { page: "creators", label: "Komikumo Creators" },
  { page: "plugin-builder", label: "Plugin Builder" },
  { page: "changelogs", label: "Changelog" },
  { page: "support", label: "Dukung Komikumo" },
  { page: "privacy", label: "Kebijakan Privasi" },
];

const ROOT_MARKER = '<div id="root"></div>';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function section(heading: string, body: string): string {
  return `<section><h2>${escapeHtml(heading)}</h2><p>${escapeHtml(body)}</p></section>`;
}

/** Text a crawler or link preview sees before React replaces the contents of #root. */
function staticBody(page: PageRoute, seo: RouteSeoMetadata): string {
  let details = "";
  if (page === "faq") {
    details = FAQ_ITEMS.map((item) => section(item.qId, item.aId)).join("");
  } else if (page === "docs") {
    details = HELP_TOPICS.map((topic) => section(topic.titleId, topic.summaryId)).join("");
  } else if (page === "privacy") {
    details =
      `<p>${escapeHtml(PRIVACY_INTRO.id)}</p>` +
      PRIVACY_SECTIONS.map(({ title, lead, paragraphs, points = [] }) =>
        section(
          title.id,
          [
            ...(lead ? [lead.id] : []),
            ...paragraphs.map((paragraph) => paragraph.id),
            ...points.map((point) => `${point.label.id}: ${point.text.id}`),
          ].join(" "),
        ),
      ).join("");
  }
  const links = [
    `<li><a href="/">Katalog Komikumo</a></li>`,
    ...PRERENDERED_PAGES.map(
      ({ page: target, label }) =>
        `<li><a href="${routeToPath(target)}">${escapeHtml(label)}</a></li>`,
    ),
    `<li><a href="https://app.komikumo.com/">Komikumo Web Reader</a></li>`,
    `<li><a href="https://github.com/glc-works/komikumo-android">Komikumo Android di GitHub</a></li>`,
  ].join("");
  return (
    `<main style="max-width:720px;margin:0 auto;padding:24px">` +
    `<h1>${escapeHtml(seo.title)}</h1><p>${escapeHtml(seo.description)}</p>` +
    `${details}<nav aria-label="Komikumo"><ul>${links}</ul></nav></main>`
  );
}

function replaceOnce(html: string, pattern: RegExp, replacement: string, what: string): string {
  if (!pattern.test(html)) throw new Error(`prerender: ${what} not found in index.html`);
  return html.replace(pattern, () => replacement);
}

function setMeta(html: string, attr: "name" | "property", key: string, content: string): string {
  return replaceOnce(
    html,
    new RegExp(`<meta\\s+${attr}="${key}"\\s+content="[^"]*"\\s*/?>`),
    `<meta ${attr}="${key}" content="${escapeHtml(content)}" />`,
    `meta ${key}`,
  );
}

/**
 * The built index.html doubles as the fallback for every path without its own
 * file (/work/:id, /l/:slug), so it must not claim a canonical URL.
 */
export function renderHomeHtml(template: string): string {
  const seo = buildRouteSeo({ page: "community", lang: "id" });
  return replaceOnce(
    template,
    new RegExp(ROOT_MARKER),
    `<div id="root">${staticBody("community", seo)}</div>`,
    "#root",
  );
}

export function renderRouteHtml(template: string, page: PageRoute): string {
  const seo = buildRouteSeo({ page, lang: "id" });
  let html = replaceOnce(
    template,
    /<title>[^<]*<\/title>/,
    `<title>${escapeHtml(seo.title)}</title>`,
    "title",
  );
  html = setMeta(html, "name", "description", seo.description);
  html = setMeta(html, "property", "og:title", seo.title);
  html = setMeta(html, "property", "og:description", seo.description);
  html = setMeta(html, "name", "twitter:title", seo.title);
  html = setMeta(html, "name", "twitter:description", seo.description);
  const canonical = escapeHtml(seo.canonicalUrl);
  html = replaceOnce(
    html,
    /<\/head>/,
    `  <link rel="canonical" href="${canonical}" />\n` +
      `    <meta property="og:url" content="${canonical}" />\n  </head>`,
    "</head>",
  );
  return replaceOnce(
    html,
    new RegExp(ROOT_MARKER),
    `<div id="root">${staticBody(page, seo)}</div>`,
    "#root",
  );
}

/** Output file name to HTML for every page written at build time. */
export function renderStaticPages(template: string): Map<string, string> {
  const files = new Map<string, string>([["index.html", renderHomeHtml(template)]]);
  for (const { page } of PRERENDERED_PAGES) {
    files.set(`${page}.html`, renderRouteHtml(template, page));
  }
  return files;
}

export function sitemapUrls(): string[] {
  return ["/", ...PRERENDERED_PAGES.map(({ page }) => routeToPath(page))].map(
    (path) => `${SITE_ORIGIN}${path}`,
  );
}
