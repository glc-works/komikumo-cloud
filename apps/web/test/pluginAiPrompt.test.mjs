import assert from "node:assert/strict";
import test from "node:test";
import {
  buildLocalFallbackInspection,
  buildPluginAiPrompt,
  normalizeUserSiteUrl,
  parseAndValidateAiPluginJson,
} from "../src/lib/pluginAiPrompt.ts";

test("normalizeUserSiteUrl accepts bare hostnames, upgrades to https, and rejects http", () => {
  const bare = normalizeUserSiteUrl("komikawan.id/komik/test-judul");
  assert.equal(bare.baseUrl, "https://komikawan.id");
  assert.equal(bare.path, "/komik/test-judul");
  assert.equal(bare.host, "komikawan.id");

  assert.throws(() => normalizeUserSiteUrl("http://komikawan.id"), /https:\/\//i);
});

test("buildLocalFallbackInspection infers site name, Indonesian lang, and directory from URL", () => {
  const res = buildLocalFallbackInspection("https://komik-awan.id/komik/solo/");
  assert.equal(res.siteName, "Komik Awan");
  assert.equal(res.lang, "id");
  assert.equal(res.mangaUrlDirectory, "/komik");
  assert.equal(res.detectedTemplate, "mangathemesia");
});

test("buildPluginAiPrompt embeds target URL, schema fields, and optional HTML snippet", () => {
  const prompt = buildPluginAiPrompt({
    lang: "id",
    targetUrl: "https://komikawan.id",
    siteName: "Komik Awan",
    sourceLang: "id",
    botChallenge: true,
    htmlSample: "<div class='bsx'><a href='/komik/a'>A</a></div>",
  });
  assert.match(prompt, /https:\/\/komikawan\.id/);
  assert.match(prompt, /manifest\.allowedHosts/);
  assert.match(prompt, /declarative_html/);
  assert.match(prompt, /<div class='bsx'>/);
});

test("parseAndValidateAiPluginJson strips markdown fences, normalizes hosts, and reports fix prompts", () => {
  const fenced = [
    "Ini plugin yang kamu minta:",
    "```json",
    JSON.stringify({
      kind: "declarative_html",
      manifest: {
        name: "Komik Awan",
        lang: "id",
        allowedHosts: ["cdn.komikawan.id"],
      },
      baseUrl: "https://komikawan.id/",
      search: { item: ".bsx", title: ".tt", url: "a[href]" },
      chapters: { item: "#chapterlist li", name: ".chapternum", url: "a[href]" },
      pages: { image: "#readerarea img", imageAttr: "data-src" },
    }),
    "```",
  ].join("\n");

  const valid = parseAndValidateAiPluginJson(fenced, "id");
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.pluginId, "id.komik-awan");
    assert.ok(valid.allowedHosts.includes("komikawan.id"));
    assert.ok(valid.allowedHosts.includes("cdn.komikawan.id"));
  }

  const invalid = parseAndValidateAiPluginJson(
    '{"kind":"declarative_html","baseUrl":"http://x.org"}',
    "en",
  );
  assert.equal(invalid.ok, false);
  if (!invalid.ok) {
    assert.match(invalid.fixPrompt, /Fix it and reply ONLY/i);
  }
});
