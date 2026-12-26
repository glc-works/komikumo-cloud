import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderHomeHtml } from "../src/lib/prerender.ts";
import { handleEdgeRequest } from "../worker/edge-worker.mjs";

const WEB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rawTemplate = fs.readFileSync(path.join(WEB_DIR, "index.html"), "utf8");
const builtHomeHtml = renderHomeHtml(rawTemplate);
const staticSitemapXml = fs.readFileSync(path.join(WEB_DIR, "public", "sitemap.xml"), "utf8");
const routesConfig = JSON.parse(
  fs.readFileSync(path.join(WEB_DIR, "public", "_routes.json"), "utf8"),
);

function makeEnv() {
  return {
    API_ORIGIN: "https://api.komikumo.test",
    ASSETS: {
      async fetch(req) {
        const u = new URL(typeof req === "string" ? req : req.url);
        if (u.pathname === "/" || u.pathname === "/index.html") {
          return new Response(builtHomeHtml, {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          });
        }
        if (u.pathname === "/sitemap.xml") {
          return new Response(staticSitemapXml, {
            status: 200,
            headers: { "Content-Type": "application/xml; charset=utf-8" },
          });
        }
        return new Response("Not Found", { status: 404 });
      },
    },
  };
}

test("_routes.json excludes static assets & prerendered pages while routing dynamic paths to _worker.js", () => {
  assert.equal(routesConfig.version, 1);
  assert.deepEqual(routesConfig.include, ["/*"]);
  assert.ok(routesConfig.exclude.includes("/assets/*"));
  assert.ok(routesConfig.exclude.includes("/download"));
  assert.ok(routesConfig.exclude.includes("/app/*"));
  assert.ok(routesConfig.exclude.includes("/en/*"));
  assert.ok(!routesConfig.exclude.includes("/"));
  assert.ok(!routesConfig.exclude.includes("/sitemap.xml"));
  assert.ok(!routesConfig.exclude.includes("/work/*"));
  assert.ok(routesConfig.include.length + routesConfig.exclude.length <= 100);
});

test("homepage / gets self-referencing canonical, og:url, and security headers", async () => {
  const res = await handleEdgeRequest(
    new Request("https://komikumo.com/"),
    makeEnv(),
    {},
    async () => {
      throw new Error("homepage should not call API");
    },
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-frame-options"), "DENY");
  assert.match(res.headers.get("content-security-policy") || "", /default-src 'self'/);
  const html = await res.text();
  assert.ok(html.includes('<link rel="canonical" href="https://komikumo.com/" />'));
  assert.ok(html.includes('<meta property="og:url" content="https://komikumo.com/" />'));
});

test("/work/:id renders work title, synopsis, canonical, CreativeWorkSeries JSON-LD, and returns 404 when missing", async () => {
  const mockFetch = async (url) => {
    if (url === "https://api.komikumo.test/v1/works/wrk_berserk") {
      return new Response(
        JSON.stringify({
          workId: "wrk_berserk",
          canonicalTitle: "BERSERK",
          author: "MIURA Kentaro",
          synopsis: "★★★★✬ 9.15\n**Year:** 1989\n\n---\n\nHis name is Guts, the Black Swordsman.",
          coverUrl: "/v1/media/covers/cov_1",
          tags: ["Action", "Dark Fantasy"],
          averageRating: 4.9,
          ratingCount: 42,
          chapterCount: 376,
          releaseYear: 1989,
          status: "ongoing",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response("Not found", { status: 404 });
  };

  const okRes = await handleEdgeRequest(
    new Request("https://komikumo.com/work/wrk_berserk"),
    makeEnv(),
    {},
    mockFetch,
  );
  assert.equal(okRes.status, 200);
  const html = await okRes.text();
  assert.ok(html.includes("<title>BERSERK — Komikumo</title>"));
  assert.ok(html.includes('<link rel="canonical" href="https://komikumo.com/work/wrk_berserk" />'));
  assert.ok(
    html.includes('property="og:image" content="https://api.komikumo.test/v1/media/covers/cov_1"'),
  );
  assert.ok(html.includes('"image":"https://api.komikumo.test/v1/media/covers/cov_1"'));
  assert.ok(html.includes('id="msync-route-jsonld"'));
  assert.ok(html.includes('"@type":"CreativeWorkSeries"'));
  assert.ok(html.includes('"ratingCount":42'));
  assert.ok(html.includes("<h1>BERSERK</h1>"));
  assert.ok(html.includes("His name is Guts, the Black Swordsman."));

  const missingRes = await handleEdgeRequest(
    new Request("https://komikumo.com/work/wrk_missing"),
    makeEnv(),
    {},
    mockFetch,
  );
  assert.equal(missingRes.status, 404);
  assert.equal(missingRes.headers.get("x-robots-tag"), "noindex, nofollow");
  const missingHtml = await missingRes.text();
  assert.ok(missingHtml.includes('name="robots" content="noindex, nofollow"'));
});

test("/l/:slug honors public indexability vs private/NSFW noindex and redirects /lists/:slug", async () => {
  const redir = await handleEdgeRequest(
    new Request("https://komikumo.com/lists/top-seinen"),
    makeEnv(),
    {},
    async () => new Response("", { status: 500 }),
  );
  assert.equal(redir.status, 301);
  assert.equal(redir.headers.get("location"), "/l/top-seinen");

  const mockFetch = async (url) => {
    if (url.endsWith("/v1/lists/top-seinen")) {
      return new Response(
        JSON.stringify({
          list: {
            slug: "top-seinen",
            title: "Top Seinen",
            description: "Best dark seinen picks",
            ownerHandle: "cid",
            visibility: "public",
            isNsfw: false,
            previewCovers: ["https://api.komikumo.com/v1/media/covers/c1"],
          },
          items: [{ workId: "wrk_1", canonicalTitle: "Vinland Saga" }],
        }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        list: {
          slug: "secret-vault",
          title: "Private Vault",
          visibility: "unlisted",
          isNsfw: true,
          previewCovers: ["https://api.komikumo.com/v1/media/covers/nsfw"],
        },
        items: [],
      }),
      { status: 200 },
    );
  };

  const pubRes = await handleEdgeRequest(
    new Request("https://komikumo.com/l/top-seinen"),
    makeEnv(),
    {},
    mockFetch,
  );
  assert.equal(pubRes.status, 200);
  assert.equal(pubRes.headers.get("x-robots-tag"), null);
  const pubHtml = await pubRes.text();
  assert.ok(pubHtml.includes('<link rel="canonical" href="https://komikumo.com/l/top-seinen" />'));
  assert.ok(pubHtml.includes("Vinland Saga"));

  const nsfwRes = await handleEdgeRequest(
    new Request("https://komikumo.com/l/secret-vault"),
    makeEnv(),
    {},
    mockFetch,
  );
  assert.equal(nsfwRes.status, 200);
  assert.equal(nsfwRes.headers.get("x-robots-tag"), "noindex, nofollow");
  const nsfwHtml = await nsfwRes.text();
  assert.ok(nsfwHtml.includes('name="robots" content="noindex, nofollow"'));
  assert.ok(!nsfwHtml.includes("/covers/nsfw"));
});

test("unknown URLs return real HTTP 404 with noindex instead of soft-404 200", async () => {
  const res = await handleEdgeRequest(
    new Request("https://komikumo.com/nonexistent-page-xyz"),
    makeEnv(),
    {},
    async () => {
      throw new Error("404 should not hit API");
    },
  );
  assert.equal(res.status, 404);
  assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
  const html = await res.text();
  assert.ok(html.includes("404"));
  assert.ok(!html.includes('rel="canonical"'));

  const headRes = await handleEdgeRequest(
    new Request("https://komikumo.com/nonexistent-page-xyz", { method: "HEAD" }),
    makeEnv(),
    {},
    async () => {
      throw new Error("404 HEAD should not hit API");
    },
  );
  assert.equal(headRes.status, 404);
  assert.equal(await headRes.text(), "");
});

test("trailing slashes and legacy routes return 301 permanent redirects and /library returns noindex", async () => {
  const slashRes = await handleEdgeRequest(
    new Request("https://komikumo.com/download/"),
    makeEnv(),
    {},
    async () => new Response("", { status: 500 }),
  );
  assert.equal(slashRes.status, 301);
  assert.equal(slashRes.headers.get("location"), "/download");

  const donateRes = await handleEdgeRequest(
    new Request("https://komikumo.com/donate"),
    makeEnv(),
    {},
    async () => new Response("", { status: 500 }),
  );
  assert.equal(donateRes.status, 301);
  assert.equal(donateRes.headers.get("location"), "/support");

  const libRes = await handleEdgeRequest(
    new Request("https://komikumo.com/library"),
    makeEnv(),
    {},
    async () => new Response("", { status: 500 }),
  );
  assert.equal(libRes.status, 200);
  assert.equal(libRes.headers.get("x-robots-tag"), "noindex, nofollow");
});

test("/sitemap.xml merges static pages with /v1/sitemap fast path and falls back cleanly to paginated /v1/works", async () => {
  const fastRes = await handleEdgeRequest(
    new Request("https://komikumo.com/sitemap.xml"),
    makeEnv(),
    {},
    async (url) => {
      if (url.endsWith("/v1/sitemap")) {
        return new Response(
          JSON.stringify({
            works: [{ workId: "wrk_alpha", updatedAtMs: Date.UTC(2026, 11, 25) }],
            lists: [{ slug: "editors-picks", updatedAtMs: Date.UTC(2026, 11, 24) }],
            creatorSeries: [{ slug: "kumo-original", updatedAtMs: Date.UTC(2026, 11, 23) }],
          }),
          { status: 200 },
        );
      }
      return new Response("", { status: 404 });
    },
  );
  assert.equal(fastRes.status, 200);
  assert.match(fastRes.headers.get("content-type") || "", /application\/xml/);
  const fastXml = await fastRes.text();
  assert.ok(fastXml.includes("<loc>https://komikumo.com/download</loc>"));
  assert.ok(fastXml.includes("<loc>https://komikumo.com/work/wrk_alpha</loc>"));
  assert.ok(fastXml.includes("<lastmod>2026-12-25</lastmod>"));
  assert.ok(fastXml.includes("<loc>https://komikumo.com/l/editors-picks</loc>"));
  assert.ok(fastXml.includes("<loc>https://komikumo.com/creators/kumo-original</loc>"));

  // Fallback when /v1/sitemap is not yet deployed (404)
  const fallbackRes = await handleEdgeRequest(
    new Request("https://komikumo.com/sitemap.xml"),
    makeEnv(),
    {},
    async (url) => {
      if (url.includes("/v1/sitemap")) return new Response("", { status: 404 });
      if (url.includes("/v1/works?limit=60&offset=0")) {
        return new Response(JSON.stringify({ works: [{ workId: "wrk_fallback" }] }), {
          status: 200,
        });
      }
      if (url.includes("/v1/works?"))
        return new Response(JSON.stringify({ works: [] }), { status: 200 });
      if (url.includes("/v1/lists?"))
        return new Response(JSON.stringify({ lists: [] }), { status: 200 });
      if (url.includes("/v1/creators/series"))
        return new Response(JSON.stringify({ series: [] }), { status: 200 });
      return new Response("", { status: 404 });
    },
  );
  assert.equal(fallbackRes.status, 200);
  const fallbackXml = await fallbackRes.text();
  assert.ok(fallbackXml.includes("<loc>https://komikumo.com/work/wrk_fallback</loc>"));
});

test("public/_headers security headers stay in sync with shared worker/sitePolicy.mjs", async () => {
  const { SECURITY_HEADERS } = await import("../worker/sitePolicy.mjs");
  const headersFile = fs.readFileSync(path.join(WEB_DIR, "public", "_headers"), "utf8");
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    assert.ok(
      headersFile.includes(`${name}: ${value}`),
      `public/_headers missing or drifted header: ${name}`,
    );
  }
});
