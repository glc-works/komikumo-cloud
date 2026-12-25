import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PRERENDERED_PAGES, renderStaticPages, sitemapUrls } from "../src/lib/prerender.ts";
import { FAQ_ITEMS } from "../src/lib/faqData.ts";
import { PRIVACY_SECTIONS } from "../src/lib/privacyPolicy.ts";
import { parseRoute } from "../src/lib/routing.ts";

const WEB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const template = fs.readFileSync(path.join(WEB_DIR, "index.html"), "utf8");
const pages = renderStaticPages(template);
const count = (html, needle) => html.split(needle).length - 1;

test("every public route gets its own title and exactly one self-referencing canonical", () => {
  const titles = new Set();
  for (const { page } of PRERENDERED_PAGES) {
    const html = pages.get(`${page}.html`);
    assert.equal(count(html, 'rel="canonical"'), 1, page);
    assert.ok(html.includes(`<link rel="canonical" href="https://komikumo.com/${page}" />`), page);
    assert.equal(count(html, 'property="og:url"'), 1, page);
    assert.equal(parseRoute(`/${page}`).page, page);
    titles.add(html.match(/<title>([^<]*)<\/title>/)[1]);
  }
  assert.equal(titles.size, PRERENDERED_PAGES.length);
});

test("index.html, the fallback for /work and /l paths, claims no canonical URL", () => {
  const home = pages.get("index.html");
  assert.equal(count(home, 'rel="canonical"'), 0);
  assert.equal(count(home, 'property="og:url"'), 0);
  assert.match(home, /<h1>Komikumo/);
});

test("pages carry readable text, unique sections, FAQ JSON-LD, and crawlable links without JavaScript", () => {
  const faq = pages.get("faq.html").replaceAll("&amp;", "&").replaceAll("&quot;", '"');
  for (const item of FAQ_ITEMS) assert.ok(faq.includes(`<h2>${item.qId}</h2>`), item.id);
  assert.ok(faq.includes('id="msync-route-jsonld"'));
  assert.ok(faq.includes('"@type":"FAQPage"'));
  for (const [file, html] of pages.entries()) {
    assert.equal(count(html, "<h1>"), 1, file);
    assert.ok(count(html, "<section>") >= 2, `${file} should have at least 2 static sections`);
    for (const { page } of PRERENDERED_PAGES) assert.ok(html.includes(`<a href="/${page}">`));
  }
});

test("the privacy page says what is sent and how to turn it off without JavaScript", () => {
  const privacy = pages.get("privacy.html");
  for (const { title } of PRIVACY_SECTIONS) assert.ok(privacy.includes(`<h2>${title.id}</h2>`));
  assert.match(privacy, /Kami tidak peduli apa yang Anda baca\. Itu kebebasan Anda\./);
  assert.match(privacy, /Pengaturan → Keamanan dan privasi/);
});

test("sitemap.xml lists exactly the prerendered pages", () => {
  const xml = fs.readFileSync(path.join(WEB_DIR, "public", "sitemap.xml"), "utf8");
  const listed = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual([...listed].sort(), sitemapUrls().sort());
});
