#!/usr/bin/env node
/**
 * Static English (/en/) page & bilingual sitemap generator for Mihon Sync gh-pages.
 *
 * Single source of truth:
 *  - Root HTML files (*.html) are Indonesian (id).
 *  - Copy dictionary lives in app.js (keeping line 3 FALLBACK_TAG untouched for CI bumps).
 *  - Running `node scripts/build-en.mjs` deterministically builds `en/*.html` and `sitemap.xml`.
 */

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const EN_DIR = path.join(ROOT, "en");
const BASE_URL = "https://msync.glcode.id";

const PAGES = [
  {
    file: "index.html",
    urlPath: "",
    priority: "1.0",
    title: "Mihon Sync — Multi-Device Manga Reader & Zero-Server Sync",
    description:
      "Open-source Mihon fork with zero-server cross-device sync (GLC Drive, WebDAV, S3/R2), Multi-Profile Encrypted Vaults, and a Rust msync-core Desktop & Web PWA companion.",
    ogTitle: "Mihon Sync — One Library. Every Screen. Zero Sync Server.",
    ogDescription:
      "Sync reading history, page position, library, categories, and multi-profile encrypted vaults across Android, Desktop, and Web with zero intermediary server.",
  },
  {
    file: "download.html",
    urlPath: "download.html",
    priority: "0.9",
    title: "Download — Mihon Sync & MSync Desktop",
    description:
      "Download Mihon Sync for Android (Standard ARM64, Universal, Huawei No-GMS, Clean BYOR, Nightly), MSync Desktop (Linux, macOS, Windows), or open the Web PWA.",
    ogTitle: "Download — Mihon Sync & MSync Desktop",
    ogDescription:
      "Signed Android APKs (Stable & Nightly), native Linux/macOS/Windows desktop builds, and Web PWA.",
  },
  {
    file: "docs.html",
    urlPath: "docs.html",
    priority: "0.8",
    title: "Docs & Guides — Mihon Sync",
    description:
      "Complete Mihon Sync guides: 5-step beginner install, .tachibk migration from Mihon, GLC Drive / WebDAV / S3-R2 sync, Multi-Profile Vaults, Desktop/PWA, and extensions.",
    ogTitle: "Docs & Guides — Mihon Sync",
    ogDescription:
      "Step-by-step documentation for installing Mihon Sync, migrating from official Mihon, zero-server sync, encrypted vaults, and extensions.",
  },
  {
    file: "faq.html",
    urlPath: "faq.html",
    priority: "0.85",
    title: "FAQ — Mihon Sync & MSync",
    description:
      "Detailed handbook-style FAQ for Mihon Sync: Installation & General, Zero-Server Cloud Sync, Stealth Vaults, Library & Smart Updates, Extensions, Local Source, Downloads, Reader, and Scoped Storage.",
    ogTitle: "FAQ — Mihon Sync & MSync",
    ogDescription:
      "In-depth answers with menu paths, tips, cautions, and folder layouts for Mihon Sync Android and MSync Desktop/Web PWA.",
  },
  {
    file: "changelogs.html",
    urlPath: "changelogs.html",
    priority: "0.7",
    title: "Changelogs — Mihon Sync & MSync Desktop",
    description:
      "Multi-version release notes for Mihon Sync Android (Stable & Nightly) and MSync Desktop (Tauri v2), fetched live from GitHub Releases.",
    ogTitle: "Changelogs — Mihon Sync & MSync Desktop",
    ogDescription:
      "Full history of feature releases, bug fixes, and binary builds for Mihon Sync and MSync Desktop.",
  },
];

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escapeAttr(str) {
  return escapeHtml(str).replaceAll('"', "&quot;");
}

function loadCopyDictionary() {
  const appJs = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  const start = appJs.indexOf("const COPY = {");
  const end = appJs.indexOf("const FALLBACK_NOTES =");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("Could not locate COPY dictionary block in app.js");
  }
  const snippet = `${appJs.slice(start, end)}\nCOPY;`;
  const dict = vm.runInNewContext(snippet, Object.create(null), {
    filename: "app.js#COPY",
  });
  if (!dict?.id || !dict?.en) {
    throw new Error("COPY dictionary in app.js must define both 'id' and 'en'");
  }
  return dict;
}

function transformToEnglish(srcHtml, page, enDict) {
  const enUrl = `${BASE_URL}/en/${page.urlPath}`;
  let out = srcHtml;

  // 1. HTML lang attribute
  out = out.replace(/<html\s+lang="id"/, '<html lang="en"');

  // 2. Title & Meta SEO tags
  out = out.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(page.title)}</title>`);
  out = out.replace(
    /<meta\s+name="description"[\s\S]*?\/>/,
    `<meta\n      name="description"\n      content="${escapeAttr(page.description)}"\n    />`,
  );
  out = out.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/>/,
    `<meta property="og:title" content="${escapeAttr(page.ogTitle)}" />`,
  );
  out = out.replace(
    /<meta\s+property="og:description"[\s\S]*?\/>/,
    `<meta\n      property="og:description"\n      content="${escapeAttr(page.ogDescription)}"\n    />`,
  );
  out = out.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/>/,
    `<meta property="og:url" content="${enUrl}" />`,
  );
  out = out.replace(
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/>/,
    `<meta property="og:image" content="${BASE_URL}/assets/og-card-en.png" />`,
  );
  out = out.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/>/,
    `<link rel="canonical" href="${enUrl}" />`,
  );

  // 3. JSON-LD URLs on home page
  if (page.file === "index.html") {
    out = out.replace(
      `"url": "${BASE_URL}/"`,
      `"url": "${BASE_URL}/en/"`,
    );
    out = out.replace(
      `"downloadUrl": "${BASE_URL}/download.html"`,
      `"downloadUrl": "${BASE_URL}/en/download.html"`,
    );
  }

  // 4. Shared static assets / CSS / JS move one directory up (../)
  // Page-to-page links (./, ./download.html, ./docs.html, ./faq.html, ./changelogs.html) stay in /en/.
  out = out.replace(/(href|src)="\.\/(favicon\.svg|styles\.css|app\.js|qr\.js)"/g, '$1="../$2"');
  out = out.replace(/(href|src)="\.\/assets\//g, '$1="../assets/');

  // 5. Pre-render leaf data-i18n text nodes with English copy for SSR / no-JS crawlers
  out = out.replace(
    /(<([a-zA-Z0-9-]+)\b[^>]*\bdata-i18n="([^"]+)"[^>]*>)([^<]*)(<\/\2>)/g,
    (full, openTag, _tag, key, _inner, closeTag) => {
      if (!(key in enDict)) return full;
      return `${openTag}${escapeHtml(enDict[key])}${closeTag}`;
    },
  );

  // 6. Language toggle initial label & search placeholders
  out = out.replace(
    /(<button[^>]*id="lang-toggle"[^>]*>)EN(<\/button>)/,
    "$1ID$2",
  );
  out = out.replace(
    'placeholder="Cari panduan / FAQ… (/)"',
    'placeholder="Filter guides / FAQ… (/)"',
  );
  out = out.replace(
    'placeholder="Cari pertanyaan FAQ… (/)"',
    'placeholder="Search FAQ questions… (/)"',
  );

  return out;
}

function buildSitemap() {
  const today = new Date().toISOString().slice(0, 10);
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
    '        xmlns:xhtml="http://www.w3.org/1999/xhtml">',
  ];

  for (const page of PAGES) {
    const idUrl = `${BASE_URL}/${page.urlPath}`;
    const enUrl = `${BASE_URL}/en/${page.urlPath}`;
    for (const loc of [idUrl, enUrl]) {
      lines.push("  <url>");
      lines.push(`    <loc>${loc}</loc>`);
      lines.push(`    <xhtml:link rel="alternate" hreflang="id" href="${idUrl}" />`);
      lines.push(`    <xhtml:link rel="alternate" hreflang="en" href="${enUrl}" />`);
      lines.push(`    <xhtml:link rel="alternate" hreflang="x-default" href="${idUrl}" />`);
      lines.push(`    <lastmod>${today}</lastmod>`);
      lines.push("    <changefreq>weekly</changefreq>");
      lines.push(`    <priority>${page.priority}</priority>`);
      lines.push("  </url>");
    }
  }

  lines.push("</urlset>", "");
  return lines.join("\n");
}

function main() {
  const dict = loadCopyDictionary();
  fs.mkdirSync(EN_DIR, { recursive: true });

  for (const page of PAGES) {
    const srcPath = path.join(ROOT, page.file);
    const dstPath = path.join(EN_DIR, page.file);
    const srcHtml = fs.readFileSync(srcPath, "utf8");
    const enHtml = transformToEnglish(srcHtml, page, dict.en);
    fs.writeFileSync(dstPath, enHtml, "utf8");
    console.log(`Built en/${page.file} (${Buffer.byteLength(enHtml)} bytes)`);
  }

  const sitemap = buildSitemap();
  fs.writeFileSync(path.join(ROOT, "sitemap.xml"), sitemap, "utf8");
  console.log(`Updated sitemap.xml (${PAGES.length * 2} bilingual URLs)`);
}

main();
