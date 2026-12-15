import test from "node:test";
import assert from "node:assert/strict";
import { buildPluginBundle } from "../src/lib/pluginTemplates.ts";
import { buildMsyncAddRepoUrl, inspectRepoOrBundleJson } from "../src/lib/repoInspector.ts";

test("buildPluginBundle emits optional auth config and enforces HTTPS loginUrl", () => {
  const bundle = buildPluginBundle({
    template: "mangathemesia",
    name: "Example Site",
    baseUrl: "https://example.org",
    lang: "en",
    version: "1.0.0",
    isNsfw: false,
    extraHosts: [],
    auth: {
      type: "webview_cookie",
      loginUrl: "https://auth.example.org/sign-in",
    },
  });

  const manifest = bundle.manifest;
  assert.equal(manifest.auth.type, "webview_cookie");
  assert.equal(manifest.auth.loginUrl, "https://auth.example.org/sign-in");
  assert.ok(manifest.allowedHosts.includes("auth.example.org"));

  assert.throws(() =>
    buildPluginBundle({
      template: "mangathemesia",
      name: "Bad Auth",
      baseUrl: "https://example.org",
      lang: "en",
      version: "1.0.0",
      isNsfw: false,
      extraHosts: [],
      auth: {
        type: "webview_cookie",
        loginUrl: "http://insecure.example.org/login",
      },
    }),
  );
});

test("inspectRepoOrBundleJson parses signed BYOR repos, standalone bundles, and builds addRepo links", () => {
  const repo = inspectRepoOrBundleJson(
    {
      signingKeyHex: "a".repeat(64),
      signatureHex: "b".repeat(128),
      index: {
        repoId: "community-demo",
        name: "Demo Signed Repo",
        plugins: [
          {
            pluginId: "id.komik",
            name: "Komik Demo",
            lang: "id",
            version: "1.2.0",
            kind: "declarative_html",
            sha256Hex: "c".repeat(64),
            allowedHosts: ["komik.example.org"],
            auth: { type: "webview_cookie", loginUrl: "https://komik.example.org/login" },
          },
        ],
      },
    },
    "https://demo.github.io/repo/index.json",
  );

  assert.equal(repo.mode, "repo");
  assert.equal(repo.hasEd25519Signature, true);
  assert.equal(repo.plugins.length, 1);
  assert.equal(repo.plugins[0].hasSha256, true);
  assert.equal(repo.plugins[0].authType, "webview_cookie");

  const addUrl = buildMsyncAddRepoUrl(
    "https://msync-web.glcode.id",
    "https://demo.github.io/repo/index.json",
    repo.signingKeyHex,
  );
  assert.ok(addUrl.includes("addRepo=https%3A%2F%2Fdemo.github.io%2Frepo%2Findex.json"));
  assert.ok(addUrl.includes(`key=${"a".repeat(64)}`));

  const bundle = buildPluginBundle({
    template: "heancms",
    name: "API Source",
    baseUrl: "https://reader.example.org",
    lang: "en",
    version: "1.0.0",
    isNsfw: false,
    extraHosts: [],
    auth: { type: "bearer_token", headerName: "X-Api-Key" },
  });
  const inspectedBundle = inspectRepoOrBundleJson(bundle);
  assert.equal(inspectedBundle.mode, "bundle");
  assert.equal(inspectedBundle.plugins[0].authType, "bearer_token");
});
