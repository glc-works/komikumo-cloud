import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  countedPath,
  createAnalytics,
  parseDownloadUrl,
  UMAMI_ORIGIN,
} from "../src/lib/analytics.ts";

const WEBSITE_ID = "0f6d2c1e-3b4a-4c5d-8e9f-102132435465";
const APK_URL =
  "https://github.com/glc-works/komikumo-android/releases/download/v0.21.3-sync.62/mihon-sync-v0.21.3-sync.62-arm64-v8a.apk";

function setup({ id = WEBSITE_ID, hostname = "komikumo.com", nav = {}, fetchFn } = {}) {
  const sent = [];
  const analytics = createAnalytics(id, {
    hostname,
    nav: { language: "id-ID", ...nav },
    fetchFn:
      fetchFn ??
      ((url, init) => {
        sent.push({ url, init, body: JSON.parse(init.body) });
        return Promise.resolve();
      }),
  });
  return { analytics, sent };
}

test("nothing is sent without a valid website ID", () => {
  for (const id of ["", "  ", "not-a-uuid"]) {
    const { analytics, sent } = setup({ id });
    analytics.countPage("/");
    analytics.countDownload(APK_URL);
    assert.equal(sent.length, 0);
  }
  const { analytics, sent } = setup({ id: null });
  analytics.countPage("/");
  assert.equal(sent.length, 0);
});

test("nothing is sent from previews or local builds", () => {
  for (const hostname of ["localhost", "abc.msync.pages.dev", "komikumo.com.example.org"]) {
    const { analytics, sent } = setup({ hostname });
    analytics.countPage("/");
    assert.equal(sent.length, 0, hostname);
  }
});

test("nothing is sent when the browser asks not to be tracked", () => {
  for (const nav of [{ doNotTrack: "1" }, { globalPrivacyControl: true }]) {
    const { analytics, sent } = setup({ nav });
    analytics.countPage("/");
    analytics.countDownload(APK_URL);
    assert.equal(sent.length, 0);
  }
});

test("a page view sends only the fixed page name, host and language", () => {
  const { analytics, sent } = setup({ id: ` ${WEBSITE_ID} ` });
  analytics.countPage("/work");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, `${UMAMI_ORIGIN}/api/send`);
  assert.equal(sent[0].init.credentials, "omit");
  assert.equal(sent[0].init.referrerPolicy, "no-referrer");
  assert.deepEqual(sent[0].body, {
    type: "event",
    payload: { website: WEBSITE_ID, hostname: "komikumo.com", language: "id-ID", url: "/work" },
  });
});

test("counted page names never say which title, list or creator is open", () => {
  const none = { work: false, list: false };
  assert.equal(countedPath("community", none), "/");
  assert.equal(countedPath("community", { work: true, list: false }), "/work");
  assert.equal(countedPath("lists", { work: false, list: true }), "/l");
  assert.equal(countedPath("creators", none), "/creators");
  assert.equal(countedPath("admin", none), null);
});

test("release downloads are counted, other links are not", () => {
  const { analytics, sent } = setup();
  analytics.countPage("/download");
  analytics.countDownload(APK_URL);
  analytics.countDownload("https://github.com/glc-works/komikumo-android/releases");

  assert.equal(sent.length, 2);
  const { payload } = sent[1].body;
  assert.equal(payload.name, "download");
  assert.equal(payload.url, "/download");
  assert.deepEqual(payload.data, {
    repo: "komikumo-android",
    tag: "v0.21.3-sync.62",
    file: "mihon-sync-v0.21.3-sync.62-arm64-v8a.apk",
  });
});

test("a blocked or failing request never throws", () => {
  const failing = [
    () => Promise.reject(new Error("blocked")),
    () => {
      throw new Error("blocked");
    },
  ];
  for (const fetchFn of failing) {
    const { analytics } = setup({ fetchFn });
    assert.doesNotThrow(() => analytics.countPage("/"));
  }
});

test("parseDownloadUrl rejects other hosts, owners and malformed links", () => {
  assert.equal(parseDownloadUrl(APK_URL.replace("github.com", "github.com.example.org")), null);
  assert.equal(parseDownloadUrl(APK_URL.replace("glc-works", "someone-else")), null);
  assert.equal(parseDownloadUrl("not a url"), null);
});

test("the Content-Security-Policy lets counts through and loads no script from Umami", () => {
  const headers = readFileSync(new URL("../public/_headers", import.meta.url), "utf8");
  const sources = (directive) =>
    new RegExp(`${directive} ([^;\\n]+)`).exec(headers)?.[1].split(" ") ?? [];
  // `https:` allows every HTTPS origin, the Umami server included.
  const connect = sources("connect-src");
  assert.ok(connect.includes("https:") || connect.includes(UMAMI_ORIGIN));
  assert.ok(!sources("script-src").includes(UMAMI_ORIGIN));
});
