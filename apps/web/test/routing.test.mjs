import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseRoute, routeToPath } from "../src/lib/routing.ts";
import {
  FALLBACK_STABLE_FEED,
  MIHON_SYNC_REPO,
  MSYNC_REPO,
  pickApkVariants,
  toReleaseDownloads,
} from "../src/lib/releases.ts";
import {
  buildPluginBundle,
  buildRepoCliCommand,
  PLUGIN_TEMPLATES,
} from "../src/lib/pluginTemplates.ts";
import { sortFilesNaturally } from "../src/lib/creatorUpload.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "..", "public");

test("parseRoute maps root, subpages, legacy .html URLs, work deep links, and in-app anchors", () => {
  assert.deepEqual(parseRoute("/"), { page: "community", workId: null, hash: "" });
  assert.deepEqual(parseRoute("/work/msw_123"), {
    page: "community",
    workId: "msw_123",
    hash: "",
  });
  assert.deepEqual(parseRoute("/creators"), {
    page: "creators",
    workId: null,
    creatorSlug: null,
    hash: "",
  });
  assert.deepEqual(parseRoute("/creators/pendekar-langit-12ab"), {
    page: "creators",
    workId: null,
    creatorSlug: "pendekar-langit-12ab",
    hash: "",
  });
  assert.deepEqual(parseRoute("/admin"), { page: "admin", workId: null, hash: "" });
  assert.deepEqual(parseRoute("/library"), { page: "library", workId: null, hash: "" });
  assert.deepEqual(parseRoute("/library.html"), { page: "library", workId: null, hash: "" });
  assert.deepEqual(parseRoute("/download"), { page: "download", workId: null, hash: "" });
  assert.deepEqual(parseRoute("/download.html"), { page: "download", workId: null, hash: "" });
  assert.deepEqual(parseRoute("/plugin-builder"), {
    page: "plugin-builder",
    workId: null,
    hash: "",
  });
  assert.deepEqual(parseRoute("/plugin-builder.html"), {
    page: "plugin-builder",
    workId: null,
    hash: "",
  });
  assert.deepEqual(parseRoute("/docs.html", "#migrate"), {
    page: "docs",
    workId: null,
    hash: "migrate",
  });
  assert.deepEqual(parseRoute("/", "#faq"), { page: "faq", workId: null, hash: "faq" });
  assert.deepEqual(parseRoute("/", "#guide"), { page: "docs", workId: null, hash: "guide" });
  for (const [path, hash] of [
    ["/privacy", ""],
    ["/privacy.html", ""],
    ["/", "#privacy"],
    ["/docs", "#privacy"],
  ]) {
    assert.equal(parseRoute(path, hash).page, "privacy", path + hash);
  }
  assert.equal(routeToPath("community", "msw_abc"), "/work/msw_abc");
  assert.equal(routeToPath("library"), "/library");
  assert.equal(routeToPath("admin"), "/admin");
  assert.equal(routeToPath("download"), "/download");
  assert.equal(routeToPath("plugin-builder"), "/plugin-builder");
  assert.equal(routeToPath("creators"), "/creators");
  assert.equal(
    routeToPath("creators", null, "pendekar-langit-12ab"),
    "/creators/pendekar-langit-12ab",
  );

  const sorted = sortFilesNaturally([{ name: "10.png" }, { name: "2.png" }, { name: "1.png" }]);
  assert.deepEqual(
    sorted.map((f) => f.name),
    ["1.png", "2.png", "10.png"],
  );
});

test("pluginTemplates generates valid .msync-src.json bundles for all 9 CMS families + custom and enforces HTTPS", () => {
  assert.equal(PLUGIN_TEMPLATES.length, 10);
  for (const tpl of PLUGIN_TEMPLATES) {
    const bundle = buildPluginBundle({
      template: tpl.key,
      name: `Demo ${tpl.key}`,
      baseUrl: "https://example.org",
      lang: "id",
      version: "1.0.0",
      isNsfw: false,
      extraHosts: ["cdn.example.org"],
    });
    assert.equal(bundle.kind, tpl.kind);
    const manifest = bundle.manifest;
    assert.equal(manifest.lang, "id");
    assert.ok(manifest.allowedHosts.includes("example.org"));
    assert.ok(manifest.allowedHosts.includes("cdn.example.org"));
  }
  assert.throws(
    () =>
      buildPluginBundle({
        template: "mangathemesia",
        name: "Insecure",
        baseUrl: "http://example.org",
        lang: "en",
        version: "1.0.0",
        isNsfw: false,
        extraHosts: [],
      }),
    /https:\/\//i,
  );
  const cmd = buildRepoCliCommand({
    template: "madara",
    name: "My Site",
    baseUrl: "https://example.org",
    lang: "id",
    version: "1.0.0",
    isNsfw: false,
    extraHosts: [],
  });
  assert.match(cmd, /npm run add:plugin -- --template=madara/);
});

test("pickApkVariants separates standard, clean, and nogms APKs cleanly", () => {
  const variants = pickApkVariants(FALLBACK_STABLE_FEED);
  assert.match(variants.arm64.name, /-arm64-v8a\.apk$/);
  assert.ok(!variants.arm64.name.includes("clean_"));
  assert.ok(!variants.arm64.name.includes("nogms_"));
  assert.match(variants.cleanArm64.name, /clean_arm64-v8a\.apk$/);
  assert.match(variants.nogmsArm64.name, /nogms_arm64-v8a\.apk$/);
});

test("toReleaseDownloads counts installers per channel and skips feeds, drafts, and metadata", () => {
  const android = toReleaseDownloads(MIHON_SYNC_REPO, [
    {
      tag_name: "v1",
      published_at: "2026-12-21T00:00:00Z",
      assets: [
        { name: "a-arm64-v8a.apk", download_count: 6 },
        { name: "a-universal.apk", download_count: 2 },
        { name: "a.apk.sha256", download_count: 50 },
      ],
    },
    { tag_name: "r8454", prerelease: true, assets: [{ name: "n.apk", download_count: 3 }] },
    {
      tag_name: "update-feed",
      prerelease: true,
      assets: [{ name: "stable.json", download_count: 7 }],
    },
    { tag_name: "v2", draft: true, assets: [{ name: "d.apk", download_count: 9 }] },
  ]);
  assert.deepEqual(
    android.map((r) => [r.channel, r.tag, r.downloads]),
    [
      ["stable", "v1", 8],
      ["nightly", "r8454", 3],
    ],
  );

  const msync = toReleaseDownloads(MSYNC_REPO, [
    { tag_name: "android-v0.9.15", assets: [{ name: "x-full.apk", download_count: 4 }] },
    {
      tag_name: "desktop-v0.9.15",
      assets: [
        { name: "Komikumo.dmg", download_count: 2 },
        { name: "latest.json", download_count: 40 },
      ],
    },
    { tag_name: "web-v1", assets: [{ name: "web.apk", download_count: 1 }] },
  ]);
  assert.deepEqual(
    msync.map((r) => [r.channel, r.downloads]),
    [
      ["experimental", 4],
      ["desktop", 2],
    ],
  );
});

test("public contract files exist and contain valid JSON for App Links & Obtainium", () => {
  const assetLinks = JSON.parse(
    fs.readFileSync(path.join(PUBLIC_DIR, ".well-known", "assetlinks.json"), "utf8"),
  );
  assert.ok(Array.isArray(assetLinks) && assetLinks.length > 0);
  assert.equal(assetLinks[0].target.package_name, "id.glcode.mihonsync");

  const obtainium = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, "obtainium.json"), "utf8"));
  assert.equal(obtainium.id, "id.glcode.mihonsync");

  const obtainiumMsync = JSON.parse(
    fs.readFileSync(path.join(PUBLIC_DIR, "obtainium-msync.json"), "utf8"),
  );
  assert.equal(obtainiumMsync.id, "id.glcode.msync");
  assert.match(obtainiumMsync.additionalSettings, /-full\\\\\.apk\$/);

  assert.ok(fs.existsSync(path.join(PUBLIC_DIR, "oauth", "callback", "index.html")));
  assert.ok(fs.existsSync(path.join(PUBLIC_DIR, "_headers")));
  assert.ok(fs.existsSync(path.join(PUBLIC_DIR, "_redirects")));
});
