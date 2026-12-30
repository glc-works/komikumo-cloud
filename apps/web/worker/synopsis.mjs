/**
 * Synopsis clean-up shared by the app (`src/lib/formatSynopsis.ts`, `src/lib/seo.ts`) and the edge
 * worker, so readers, search engines and link previews get the same text.
 */

/**
 * Cleans scraper/Markdown noise from catalog synopses (e.g. MangaDex/aggregator
 * `**Year:** 2020 · **Views:** ... --- ... **Links:** - [AniList](...)`) into
 * clean editorial paragraphs without raw Markdown syntax.
 */
export function cleanSynopsisParagraphs(raw) {
  if (!raw) return [];

  let text = raw.replace(/\r\n?/g, "\n").trim();
  if (!text) return [];

  // Strip trailing scraped "**Links:** ..." / "**Alternative Names:** ..." / "**Official ..." footers
  // because those are already rendered in dedicated structured sections below the synopsis.
  text = text.replace(
    /(?:\n+|\s+)(?:\*\*)?(?:Links|Official\s+Links|Alternative\s+Names|Alternative\s+Titles|Original\s+Webcomic)(?:\*\*)?\s*:[\s\S]*$/i,
    "",
  );

  // Strip leading scraped metadata banner like "**Year:** 2020 · **Views:** 147.9K ---"
  // Each label ends where the next one starts, which keeps hostile input from backtracking.
  text = text.replace(/^(?:\*\*[^*]+:\*\*[^*\n-]*(?:\n\s*)?)+(?:-{3,}|\n+)\s*/i, "");

  // Strip stray horizontal rules (`---` or `***`)
  text = text.replace(/(?:^|\s)[-*_]{3,}(?=\s|$)/g, "\n\n");

  // Convert Markdown links `[Label](https://...)` -> `Label`
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1");

  // Strip bold/italic/code Markdown markers cleanly while preserving inner text
  text = text
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/__([^_\n]+)__/g, "$1")
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=$|[\s.,!?;:)])/g, "$1$2")
    .replace(/(^|[\s(])_([^_\n]+)_(?=$|[\s.,!?;:)])/g, "$1$2")
    .replace(/`([^`\n]+)`/g, "$1");

  // Remove HTML leftovers if any slipped in
  text = text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?[^>]+>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'");

  return text
    .split(/\n{2,}/)
    .map((para) => para.replace(/\s+/g, " ").trim())
    .filter((para) => para.length > 0);
}

export function cleanSynopsisPreview(raw) {
  return cleanSynopsisParagraphs(raw).join(" ");
}

/** One line for descriptions: also drops the scraped lines that hold nothing but a star score. */
export function cleanSynopsisForMeta(raw) {
  return cleanSynopsisPreview(String(raw ?? "").replace(/^(?=.*[★☆✬✭✮✯])[★☆✬✭✮✯\d.\s]+$/gm, ""));
}
