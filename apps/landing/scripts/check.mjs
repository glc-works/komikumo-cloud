#!/usr/bin/env node
/**
 * Automated static site validator for Mihon Sync gh-pages.
 *
 * Checks:
 *  1. JS syntax (`node --check`) for app.js, qr.js, scripts/*.mjs
 *  2. Release-workflow contract: app.js line 3 keeps `const FALLBACK_TAG = "v...";`
 *  3. 100% COPY.id <-> COPY.en parity and all `data-i18n` keys exist in both
 *  4. All local relative href/src targets and #anchor IDs across all 11 HTML files
 *  5. Bilingual SEO symmetry (lang, canonical, hreflang id/en/x-default, og:image)
 *  6. Balanced [data-lang="id"] / [data-lang="en"] blocks and sitemap.xml coverage
 */

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const BASE_URL = "https://msync.glcode.id";

const PAGE_PAIRS = [
  { file: "index.html", urlPath: "" },
  { file: "download.html", urlPath: "download.html" },
  { file: "docs.html", urlPath: "docs.html" },
  { file: "faq.html", urlPath: "faq.html" },
  { file: "changelogs.html", urlPath: "changelogs.html" },
];

const ALL_HTML = [
  ...PAGE_PAIRS.map((p) => p.file),
  ...PAGE_PAIRS.map((p) => `en/${p.file}`),
  "404.html",
];

const errors = [];
let passedChecks = 0;

function check(cond, msg) {
  if (cond) {
    passedChecks += 1;
  } else {
    errors.push(msg);
  }
}

function loadCopy() {
  const appJs = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  const lines = appJs.split(/\r?\n/);
  check(
    /^const FALLBACK_TAG = "v\d+\.\d+\.\d+-sync\.\d+";$/.test(lines[2] || ""),
    `app.js line 3 must preserve FALLBACK_TAG contract for release automation, got: ${JSON.stringify(lines[2])}`,
  );

  const start = appJs.indexOf("const COPY = {");
  const end = appJs.indexOf("const FALLBACK_NOTES =");
  const dict = vm.runInNewContext(`${appJs.slice(start, end)}\nCOPY;`, Object.create(null));
  return dict;
}

function extractIds(html) {
  const ids = new Set();
  for (const m of html.matchAll(/\bid="([^"]+)"/g)) {
    ids.add(m[1]);
  }
  return ids;
}

function main() {
  // 1. JS syntax checks
  for (const jsFile of ["app.js", "qr.js", "scripts/build-en.mjs", "scripts/check.mjs"]) {
    const full = path.join(ROOT, jsFile);
    try {
      execFileSync(process.execPath, ["--check", full], { stdio: "pipe" });
      check(true, `syntax ok: ${jsFile}`);
    } catch (err) {
      check(false, `JS syntax error in ${jsFile}: ${err.stderr?.toString() || err.message}`);
    }
  }

  // 2. COPY parity
  const copy = loadCopy();
  const idKeys = new Set(Object.keys(copy.id));
  const enKeys = new Set(Object.keys(copy.en));
  const missingInEn = [...idKeys].filter((k) => !enKeys.has(k));
  const missingInId = [...enKeys].filter((k) => !idKeys.has(k));
  check(missingInEn.length === 0, `Keys in COPY.id missing from COPY.en: ${missingInEn.join(", ")}`);
  check(missingInId.length === 0, `Keys in COPY.en missing from COPY.id: ${missingInId.join(", ")}`);

  // Preload all HTML contents & IDs
  const htmlMap = new Map();
  const idMap = new Map();
  for (const rel of ALL_HTML) {
    const abs = path.join(ROOT, rel);
    check(fs.existsSync(abs), `Missing HTML file: ${rel}`);
    if (fs.existsSync(abs)) {
      const content = fs.readFileSync(abs, "utf8");
      htmlMap.set(rel, content);
      idMap.set(rel, extractIds(content));
    }
  }

  // 3. Validate data-i18n keys, relative links/assets, and #anchors across all HTML files
  for (const [rel, html] of htmlMap.entries()) {
    const dir = path.dirname(path.join(ROOT, rel));

    // data-i18n keys
    for (const m of html.matchAll(/\bdata-i18n="([^"]+)"/g)) {
      const key = m[1];
      check(
        idKeys.has(key) && enKeys.has(key),
        `${rel}: data-i18n="${key}" missing in COPY.id or COPY.en`,
      );
    }

    // href & src relative files + anchors
    for (const m of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
      const raw = m[1];
      if (
        !raw ||
        raw.startsWith("http://") ||
        raw.startsWith("https://") ||
        raw.startsWith("mailto:") ||
        raw.startsWith("data:") ||
        raw.startsWith("javascript:") ||
        raw === "/app/" ||
        raw.startsWith("/app/")
      ) {
        continue;
      }

      if (raw.startsWith("#")) {
        const anchor = raw.slice(1);
        if (anchor) {
          check(idMap.get(rel)?.has(anchor), `${rel}: broken same-page anchor "${raw}"`);
        }
        continue;
      }

      const [rawPath, anchor] = raw.split("#");
      let resolved = rawPath.startsWith("/") ? path.join(ROOT, rawPath.slice(1)) : path.resolve(dir, rawPath);
      if (rawPath.endsWith("/") || (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory())) {
        resolved = path.join(resolved, "index.html");
      }
      const targetExists = fs.existsSync(resolved);
      check(targetExists, `${rel}: broken relative reference "${raw}" -> ${path.relative(ROOT, resolved)}`);

      if (targetExists && anchor) {
        const targetRel = path.relative(ROOT, resolved).replaceAll("\\", "/");
        const targetIds = idMap.get(targetRel) || extractIds(fs.readFileSync(resolved, "utf8"));
        check(targetIds.has(anchor), `${rel}: broken cross-page anchor "${raw}" (missing #${anchor} in ${targetRel})`);
      }
    }

    // og:image exists on disk when pointing to BASE_URL
    const ogImg = html.match(/<meta\s+property="og:image"\s+content="([^"]+)"/);
    if (ogImg && ogImg[1].startsWith(`${BASE_URL}/`)) {
      const assetRel = ogImg[1].slice(BASE_URL.length + 1);
      check(fs.existsSync(path.join(ROOT, assetRel)), `${rel}: og:image missing on disk (${assetRel})`);
    }
  }

  // 4. Bilingual SEO & asset path checks per pair
  for (const { file, urlPath } of PAGE_PAIRS) {
    const idHtml = htmlMap.get(file) || "";
    const enHtml = htmlMap.get(`en/${file}`) || "";
    const idUrl = `${BASE_URL}/${urlPath}`;
    const enUrl = `${BASE_URL}/en/${urlPath}`;

    check(/<html\s+lang="id"/.test(idHtml), `${file}: expected <html lang="id">`);
    check(/<html\s+lang="en"/.test(enHtml), `en/${file}: expected <html lang="en">`);
    check(idHtml.includes(`<link rel="canonical" href="${idUrl}" />`), `${file}: canonical mismatch`);
    check(enHtml.includes(`<link rel="canonical" href="${enUrl}" />`), `en/${file}: canonical mismatch`);
    check(idHtml.includes(`hreflang="en" href="${enUrl}"`), `${file}: missing hreflang="en"`);
    check(enHtml.includes(`hreflang="id" href="${idUrl}"`), `en/${file}: missing hreflang="id"`);
    check(idHtml.includes(`hreflang="x-default" href="${idUrl}"`), `${file}: missing hreflang="x-default"`);
    check(enHtml.includes(`hreflang="x-default" href="${idUrl}"`), `en/${file}: missing hreflang="x-default"`);
    check(idHtml.includes(`assets/og-card.png`), `${file}: expected og-card.png`);
    check(enHtml.includes(`assets/og-card-en.png`), `en/${file}: expected og-card-en.png`);
    check(!/(?:href|src)="\.\/(?:styles\.css|app\.js|qr\.js|favicon\.svg|assets\/)/.test(enHtml), `en/${file}: unrewritten ./ asset path found`);
    check(/id="lang-toggle"[^>]*>EN<\/button>/.test(idHtml), `${file}: #lang-toggle should default to EN`);
    check(/id="lang-toggle"[^>]*>ID<\/button>/.test(enHtml), `en/${file}: #lang-toggle should default to ID`);
  }

  // 5. Balanced [data-lang] blocks in docs & faq
  for (const rel of ["docs.html", "faq.html", "en/docs.html", "en/faq.html"]) {
    const html = htmlMap.get(rel) || "";
    const idCount = (html.match(/\bdata-lang="id"/g) || []).length;
    const enCount = (html.match(/\bdata-lang="en"/g) || []).length;
    check(idCount === enCount && idCount > 0, `${rel}: unbalanced data-lang blocks (id=${idCount}, en=${enCount})`);
  }

  // 6. Sitemap coverage
  const sitemap = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8");
  for (const { urlPath } of PAGE_PAIRS) {
    check(sitemap.includes(`<loc>${BASE_URL}/${urlPath}</loc>`), `sitemap.xml missing ID URL: ${urlPath}`);
    check(sitemap.includes(`<loc>${BASE_URL}/en/${urlPath}</loc>`), `sitemap.xml missing EN URL: en/${urlPath}`);
  }

  // 7. MSync hub trust & distribution files (App Links, OAuth callback fallback, Obtainium preset, Cloudflare headers)
  for (const requiredFile of [
    ".well-known/assetlinks.json",
    "oauth/callback/index.html",
    "obtainium.json",
    "_headers",
  ]) {
    check(fs.existsSync(path.join(ROOT, requiredFile)), `Missing required hub file: ${requiredFile}`);
  }
  for (const jsonFile of [".well-known/assetlinks.json", "obtainium.json"]) {
    try {
      JSON.parse(fs.readFileSync(path.join(ROOT, jsonFile), "utf8"));
      check(true, `valid JSON: ${jsonFile}`);
    } catch (err) {
      check(false, `Invalid JSON in ${jsonFile}: ${err.message}`);
    }
  }

  if (errors.length > 0) {
    console.error(`\n❌ Site check failed with ${errors.length} error(s):`);
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  console.log(
    `✅ All ${passedChecks} site checks passed! (${ALL_HTML.length} HTML files, ${idKeys.size} bilingual i18n keys, 10 sitemap URLs)`,
  );
}

main();
