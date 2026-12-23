import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initAnalytics, parseDownloadUrl, UMAMI_ORIGIN } from "../src/lib/analytics.ts";

const WEBSITE_ID = "0f6d2c1e-3b4a-4c5d-8e9f-102132435465";
const APK_URL =
  "https://github.com/glc-works/komikumo-android/releases/download/v0.21.3-sync.62/mihon-sync-v0.21.3-sync.62-arm64-v8a.apk";

function fakeDocument() {
  const scripts = [];
  const listeners = {};
  return {
    scripts,
    listeners,
    head: { appendChild: (node) => scripts.push(node) },
    createElement: () => {
      const attributes = {};
      return { attributes, setAttribute: (name, value) => (attributes[name] = value) };
    },
    addEventListener: (name, listener) => (listeners[name] = listener),
  };
}

function clickOn(href) {
  return { target: { closest: () => (href ? { href } : null) } };
}

test("initAnalytics loads nothing without a valid website ID", () => {
  for (const id of [undefined, "", "  ", "not-a-uuid"]) {
    const doc = fakeDocument();
    assert.equal(initAnalytics(id, doc), false);
    assert.equal(doc.scripts.length, 0);
    assert.deepEqual(doc.listeners, {});
  }
});

test("initAnalytics loads the tracker without query strings or hashes", () => {
  const doc = fakeDocument();
  assert.equal(initAnalytics(` ${WEBSITE_ID} `, doc), true);
  const [script] = doc.scripts;
  assert.equal(script.src, `${UMAMI_ORIGIN}/script.js`);
  assert.equal(script.attributes["data-website-id"], WEBSITE_ID);
  assert.equal(script.attributes["data-exclude-search"], "true");
  assert.equal(script.attributes["data-exclude-hash"], "true");
  assert.match(script.attributes["data-domains"], /(^|,)komikumo\.com(,|$)/);
});

test("release downloads are counted, other links are not", (t) => {
  const calls = [];
  globalThis.umami = { track: (...args) => calls.push(args) };
  t.after(() => delete globalThis.umami);
  const doc = fakeDocument();
  initAnalytics(WEBSITE_ID, doc);

  doc.listeners.click(clickOn(APK_URL));
  doc.listeners.click(clickOn("https://github.com/glc-works/komikumo-android/releases"));
  doc.listeners.click(clickOn(null));

  assert.deepEqual(calls, [
    [
      "download",
      {
        repo: "komikumo-android",
        tag: "v0.21.3-sync.62",
        file: "mihon-sync-v0.21.3-sync.62-arm64-v8a.apk",
      },
    ],
  ]);
});

test("a download click is harmless when the tracker is blocked", () => {
  const doc = fakeDocument();
  initAnalytics(WEBSITE_ID, doc);
  assert.doesNotThrow(() => doc.listeners.click(clickOn(APK_URL)));
});

test("parseDownloadUrl rejects other hosts, owners and malformed links", () => {
  assert.equal(parseDownloadUrl(APK_URL.replace("github.com", "github.com.example.org")), null);
  assert.equal(parseDownloadUrl(APK_URL.replace("glc-works", "someone-else")), null);
  assert.equal(parseDownloadUrl("not a url"), null);
});

test("the Content-Security-Policy lets the tracker load and report", () => {
  const headers = readFileSync(new URL("../public/_headers", import.meta.url), "utf8");
  for (const directive of ["script-src", "connect-src"]) {
    const sources = new RegExp(`${directive} ([^;\\n]+)`).exec(headers)?.[1].split(" ") ?? [];
    assert.ok(sources.includes(UMAMI_ORIGIN), `${directive} must allow ${UMAMI_ORIGIN}`);
  }
});
