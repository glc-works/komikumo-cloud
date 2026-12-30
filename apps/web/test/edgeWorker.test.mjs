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
  const embedded = html.match(
    /<script id="komikumo-route-work" type="application\/json">([^<]*)<\/script>/,
  );
  assert.ok(embedded, "the app needs the work in the page to show it without the API");
  assert.equal(JSON.parse(embedded[1]).canonicalTitle, "BERSERK");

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
          items: [{ work: { workId: "wrk_1", canonicalTitle: "Vinland Saga" }, position: 0 }],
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
  assert.ok(pubHtml.includes('<li><a href="/work/wrk_1">Vinland Saga</a></li>'));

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

test("/sitemap.xml merges static pages with /v1/sitemap and answers 503 instead of a partial sitemap when the API fails", async () => {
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

  const realError = console.error;
  console.error = () => {};
  try {
    for (const path of ["/sitemap.xml", "/sitemap-static.xml", "/sitemap-works-1.xml"]) {
      const res = await handleEdgeRequest(
        new Request(`https://komikumo.com${path}`),
        makeEnv(),
        {},
        async () => new Response("", { status: 500 }),
      );
      assert.equal(res.status, 503, path);
      assert.equal(res.headers.get("retry-after"), "120");
      assert.equal(res.headers.get("cache-control"), "no-store");
    }
  } finally {
    console.error = realError;
  }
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

test("multi-page catalog switches /sitemap.xml to <sitemapindex> with /sitemap-static.xml and /sitemap-works-{n}.xml", async () => {
  const mockFetch = async (url) => {
    if (url.endsWith("/v1/sitemap")) {
      return new Response(
        JSON.stringify({
          page: 1,
          pageSize: 25000,
          totalWorks: 42000,
          totalPages: 2,
          works: [{ workId: "wrk_p1", updatedAtMs: 1798156800000 }],
          lists: [{ slug: "top-lists", updatedAtMs: 1798156800000 }],
          creatorSeries: [{ slug: "origin-1", updatedAtMs: 1798156800000 }],
        }),
        { status: 200 },
      );
    }
    if (url.endsWith("/v1/sitemap?page=2")) {
      return new Response(
        JSON.stringify({
          page: 2,
          pageSize: 25000,
          totalWorks: 42000,
          totalPages: 2,
          works: [{ workId: "wrk_p2", updatedAtMs: 1798156800000 }],
          lists: [],
          creatorSeries: [],
        }),
        { status: 200 },
      );
    }
    if (url.endsWith("/v1/sitemap?page=3")) {
      return new Response(
        JSON.stringify({
          page: 3,
          pageSize: 25000,
          totalWorks: 42000,
          totalPages: 2,
          works: [],
          lists: [],
          creatorSeries: [],
        }),
        { status: 200 },
      );
    }
    return new Response("", { status: 404 });
  };

  const idxRes = await handleEdgeRequest(
    new Request("https://komikumo.com/sitemap.xml"),
    makeEnv(),
    {},
    mockFetch,
  );
  assert.equal(idxRes.status, 200);
  const idxXml = await idxRes.text();
  assert.ok(idxXml.includes("<sitemapindex"));
  assert.ok(idxXml.includes("<loc>https://komikumo.com/sitemap-static.xml</loc>"));
  assert.ok(idxXml.includes("<loc>https://komikumo.com/sitemap-works-1.xml</loc>"));
  assert.ok(idxXml.includes("<loc>https://komikumo.com/sitemap-works-2.xml</loc>"));

  const staticRes = await handleEdgeRequest(
    new Request("https://komikumo.com/sitemap-static.xml"),
    makeEnv(),
    {},
    mockFetch,
  );
  assert.equal(staticRes.status, 200);
  const staticXml = await staticRes.text();
  assert.ok(staticXml.includes("<loc>https://komikumo.com/l/top-lists</loc>"));
  assert.ok(staticXml.includes("<loc>https://komikumo.com/creators/origin-1</loc>"));

  const page2Res = await handleEdgeRequest(
    new Request("https://komikumo.com/sitemap-works-2.xml"),
    makeEnv(),
    {},
    mockFetch,
  );
  assert.equal(page2Res.status, 200);
  const page2Xml = await page2Res.text();
  assert.ok(page2Xml.includes("<loc>https://komikumo.com/work/wrk_p2</loc>"));

  const oobRes = await handleEdgeRequest(
    new Request("https://komikumo.com/sitemap-works-3.xml"),
    makeEnv(),
    {},
    mockFetch,
  );
  assert.equal(oobRes.status, 404);
});

test("upstream 5xx failures emit structured JSON error logs instead of silent drops", async () => {
  const logged = [];
  const origError = console.error;
  console.error = (msg) => logged.push(String(msg));
  try {
    await handleEdgeRequest(
      new Request("https://komikumo.com/work/wrk_fail"),
      makeEnv(),
      {},
      async () => new Response("Internal error", { status: 503 }),
    );
  } finally {
    console.error = origError;
  }
  assert.ok(logged.length >= 1);
  const parsed = JSON.parse(logged[0]);
  assert.equal(parsed.service, "komikumo-edge");
  assert.equal(parsed.event, "upstream_http_error");
  assert.equal(parsed.status, 503);
});

test("API outages and rate limits answer 503 with the app shell, never an indexable copy of the homepage", async () => {
  const origError = console.error;
  console.error = () => {};
  try {
    for (const path of ["/work/wrk_busy", "/l/busy-list", "/creators/busy-series"]) {
      for (const upstream of [429, 500]) {
        const res = await handleEdgeRequest(
          new Request(`https://komikumo.com${path}`),
          makeEnv(),
          {},
          async () => new Response("", { status: upstream }),
        );
        assert.equal(res.status, 503, `${path} on ${upstream}`);
        assert.equal(res.headers.get("retry-after"), "120");
        assert.equal(res.headers.get("cache-control"), "no-store");
        assert.ok((await res.text()).includes('<div id="root">'));
      }
    }
  } finally {
    console.error = origError;
  }
});

test("work data embedded in the page cannot close its script tag", async () => {
  const res = await handleEdgeRequest(
    new Request("https://komikumo.com/work/wrk_xss"),
    makeEnv(),
    {},
    async () =>
      Response.json({
        workId: "wrk_xss",
        canonicalTitle: "Title",
        synopsis: "</script><script>alert(1)</script>",
      }),
  );
  assert.ok(!(await res.text()).includes("<script>alert(1)"));
});

test("works are cached at the edge, refreshed after five minutes, and served stale when the API fails", async () => {
  const store = new Map();
  const realNow = Date.now;
  const realError = console.error;
  let now = 1_000_000;
  let calls = 0;
  let upstream = () => Response.json({ workId: "wrk_c", canonicalTitle: "First Title" });
  globalThis.caches = {
    default: {
      match: async (url) => store.get(url)?.clone(),
      put: async (url, res) => void store.set(url, res),
      delete: async (url) => store.delete(url),
    },
  };
  Date.now = () => now;
  console.error = () => {};
  const open = async () => {
    const res = await handleEdgeRequest(
      new Request("https://komikumo.com/work/wrk_c"),
      makeEnv(),
      {},
      async () => {
        calls += 1;
        return upstream();
      },
    );
    return { status: res.status, html: await res.text() };
  };
  try {
    assert.match((await open()).html, /<h1>First Title<\/h1>/);
    await open();
    assert.equal(calls, 1, "a second view within five minutes needs no API call");

    now += 6 * 60 * 1000;
    upstream = () => Response.json({ workId: "wrk_c", canonicalTitle: "New Title" });
    assert.match((await open()).html, /<h1>New Title<\/h1>/);

    now += 6 * 60 * 1000;
    upstream = () => new Response("", { status: 429 });
    const stale = await open();
    assert.equal(stale.status, 200);
    assert.match(stale.html, /<h1>New Title<\/h1>/);

    upstream = () => new Response("", { status: 404 });
    assert.equal((await open()).status, 404);
    upstream = () => new Response("", { status: 500 });
    assert.equal((await open()).status, 503, "a removed work leaves no copy behind");
  } finally {
    delete globalThis.caches;
    Date.now = realNow;
    console.error = realError;
  }
});

test("a merged work redirects to the work that replaced it", async () => {
  const res = await handleEdgeRequest(
    new Request("https://komikumo.com/work/wrk_old?ref=share"),
    makeEnv(),
    {},
    async () => Response.json({ workId: "wrk_new", canonicalTitle: "Merged" }),
  );
  assert.equal(res.status, 301);
  assert.equal(res.headers.get("location"), "/work/wrk_new?ref=share");
});

test("works the API keeps out of search are still readable but say noindex", async () => {
  const res = await handleEdgeRequest(
    new Request("https://komikumo.com/work/wrk_draft"),
    makeEnv(),
    {},
    async () => Response.json({ workId: "wrk_draft", canonicalTitle: "Draft", noindex: true }),
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
  const html = await res.text();
  assert.ok(html.includes('name="robots" content="noindex, nofollow"'));
  assert.ok(html.includes("<h1>Draft</h1>"));
});

test("link previews get the same clean synopsis as the app", async () => {
  const synopsis =
    "★★★★✬ 9.15\n**Year:** 2020 · **Views:** 147.9K\n---\nA **hero** rises.\n\n**Links:** - [AniList](https://anilist.co/1)";
  const res = await handleEdgeRequest(
    new Request("https://komikumo.com/work/wrk_s"),
    makeEnv(),
    {},
    async () => Response.json({ workId: "wrk_s", canonicalTitle: "S", synopsis }),
  );
  const html = await res.text();
  assert.ok(html.includes('<meta name="description" content="A hero rises." />'));
  assert.ok(html.includes("<p>A hero rises.</p>"));
});

test("a synopsis made of endless labels cannot stall the edge worker", async () => {
  const started = performance.now();
  const res = await handleEdgeRequest(
    new Request("https://komikumo.com/work/wrk_slow"),
    makeEnv(),
    {},
    async () =>
      Response.json({
        workId: "wrk_slow",
        canonicalTitle: "Slow",
        synopsis: `${"**a:** ".repeat(280)}x`,
      }),
  );
  assert.equal(res.status, 200);
  assert.ok(performance.now() - started < 1000);
});

test("a synopsis made only of site labels falls back to a description of the title", async () => {
  const res = await handleEdgeRequest(
    new Request("https://komikumo.com/work/wrk_stars"),
    makeEnv(),
    {},
    async () =>
      new Response(
        JSON.stringify({
          workId: "wrk_stars",
          canonicalTitle: "Star Title",
          synopsis: "★★★★✬ 9.15",
        }),
        { status: 200 },
      ),
  );
  const html = await res.text();
  assert.match(html, /name="description" content="[^"]*Star Title/);
  assert.match(html, /<h2>Sinopsis<\/h2><p>[^<]*Star Title/);
});
