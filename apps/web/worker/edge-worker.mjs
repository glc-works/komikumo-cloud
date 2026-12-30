import {
  DEFAULT_API_ORIGIN,
  INDEX_ROBOTS,
  NOINDEX_ROBOTS,
  OG_IMAGE_ID as DEFAULT_OG_IMAGE,
  PUBLIC_STATIC_ROUTES,
  SECURITY_HEADERS,
  SITE_ORIGIN,
} from "./sitePolicy.mjs";
import { cleanSynopsisForMeta } from "./synopsis.mjs";

const API_TIMEOUT_MS = 4000;
const SITEMAP_CACHE_SECONDS = 3600;
const MAX_SITEMAP_URLS = 49000;
const FALLBACK_WORKS_PAGE_SIZE = 60;
const FALLBACK_WORKS_MAX_PAGES = 25;
const FALLBACK_WORKS_CONCURRENCY = 5;
const UPSTREAM_RETRY_SECONDS = 120;
const WORK_FRESH_MS = 5 * 60 * 1000;
const WORK_STALE_SECONDS = 24 * 60 * 60;
const WORK_REFRESH_TIMEOUT_MS = 1500;
const WORK_CACHED_AT_HEADER = "X-Komikumo-Cached-At";

const TRAILING_SLASH_STATIC_PAGES = new Set(PUBLIC_STATIC_ROUTES.map((r) => `${r.path}/`));

const STATIC_REDIRECTS = new Map([
  ["/index.html", "/"],
  ["/plugins", "/plugin-builder"],
  ["/plugins/", "/plugin-builder"],
  ["/plugins.html", "/plugin-builder"],
  ["/donate", "/support"],
  ["/donate/", "/support"],
  ["/donate.html", "/support"],
  ["/work", "/"],
  ["/work/", "/"],
  ["/l", "/lists"],
  ["/l/", "/lists"],
]);

const NAV_LINKS_HTML =
  `<nav aria-label="Komikumo"><ul>` +
  `<li><a href="/">Katalog Komikumo</a></li>` +
  PUBLIC_STATIC_ROUTES.map((r) => `<li><a href="${r.path}">${r.label}</a></li>`).join("") +
  `</ul></nav>`;

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeXml(value) {
  return escapeHtml(value).replace(/'/g, "&apos;");
}

function truncateText(text, maxLen = 160) {
  const clean = cleanSynopsisForMeta(text);
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function safeHttpsImage(url, apiOrigin = DEFAULT_API_ORIGIN) {
  if (typeof url !== "string") return DEFAULT_OG_IMAGE;
  const trimmed = url.trim();
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("/v1/")) return `${apiOrigin}${trimmed}`;
  return DEFAULT_OG_IMAGE;
}

function formatIsoDate(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return null;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function replaceMeta(html, attr, key, content) {
  const pattern = new RegExp(`<meta\\s+${attr}="${key}"\\s+content="[^"]*"\\s*/?>`, "i");
  const tag = `<meta ${attr}="${key}" content="${escapeHtml(content)}" />`;
  if (pattern.test(html)) {
    return html.replace(pattern, () => tag);
  }
  return html.replace(/<\/head>/i, () => `    ${tag}\n  </head>`);
}

function replaceRootHtml(template, innerHtml) {
  const markerPattern = /<!--ssr-root-start-->[\s\S]*?<!--ssr-root-end-->/;
  if (markerPattern.test(template)) {
    return template.replace(
      markerPattern,
      () => `<!--ssr-root-start-->${innerHtml}<!--ssr-root-end-->`,
    );
  }
  const emptyRootPattern = /<div id="root"><\/div>/;
  if (emptyRootPattern.test(template)) {
    return template.replace(emptyRootPattern, () => `<div id="root">${innerHtml}</div>`);
  }
  return template.replace(
    /<div id="root">[\s\S]*?<\/div>(?=\s*<script\b)/,
    () => `<div id="root">${innerHtml}</div>`,
  );
}

function applySeoToHtml(template, seo, bodyHtml) {
  let html = template.replace(
    /<title>[^<]*<\/title>/i,
    () => `<title>${escapeHtml(seo.title)}</title>`,
  );
  html = replaceMeta(html, "name", "description", seo.description);
  html = replaceMeta(html, "name", "robots", seo.robots);
  html = replaceMeta(html, "property", "og:title", seo.title);
  html = replaceMeta(html, "property", "og:description", seo.description);
  html = replaceMeta(html, "property", "og:type", seo.ogType || "website");
  html = replaceMeta(html, "property", "og:image", seo.ogImage || DEFAULT_OG_IMAGE);
  html = replaceMeta(html, "property", "og:image:alt", seo.ogImageAlt || seo.title);
  html = replaceMeta(html, "name", "twitter:title", seo.title);
  html = replaceMeta(html, "name", "twitter:description", seo.description);
  html = replaceMeta(html, "name", "twitter:image", seo.ogImage || DEFAULT_OG_IMAGE);
  html = replaceMeta(html, "name", "twitter:image:alt", seo.ogImageAlt || seo.title);

  // Strip any existing canonical / og:url / route JSON-LD before injecting exact route tags.
  html = html.replace(/\s*<link\s+rel="canonical"[^>]*\/?>/gi, "");
  html = html.replace(/\s*<meta\s+property="og:url"[^>]*\/?>/gi, "");
  html = html.replace(/\s*<script\s+id="msync-route-jsonld"[^>]*>[\s\S]*?<\/script>/gi, "");

  let headInject = "";
  if (seo.canonicalUrl) {
    const canonical = escapeHtml(seo.canonicalUrl);
    headInject += `    <link rel="canonical" href="${canonical}" />\n`;
    headInject += `    <meta property="og:url" content="${canonical}" />\n`;
  }
  if (seo.jsonLd) {
    const safeJson = JSON.stringify(seo.jsonLd).replace(/</g, "\\u003c");
    headInject += `    <script id="msync-route-jsonld" type="application/ld+json">${safeJson}</script>\n`;
  }
  if (seo.routeWork) {
    const safeJson = JSON.stringify(seo.routeWork).replace(/</g, "\\u003c");
    headInject += `    <script id="komikumo-route-work" type="application/json">${safeJson}</script>\n`;
  }
  if (headInject) {
    html = html.replace(/<\/head>/i, () => `${headInject}  </head>`);
  }

  if (bodyHtml !== null && bodyHtml !== undefined) {
    html = replaceRootHtml(html, bodyHtml);
  }
  return html;
}

function makeHtmlResponse(
  html,
  { status = 200, cacheControl, noindex = false, isHead = false } = {},
) {
  const headers = new Headers({
    ...SECURITY_HEADERS,
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": cacheControl || "public, max-age=0, must-revalidate",
  });
  if (noindex) {
    headers.set("X-Robots-Tag", NOINDEX_ROBOTS);
  }
  return new Response(isHead ? null : html, { status, headers });
}

/**
 * The app shell for when the API is down or rate limits us. Browsers still run it and retry, while
 * 503 tells crawlers to come back later instead of indexing every such page as the homepage.
 */
function makeUpstreamErrorResponse(template, isHead) {
  const response = makeHtmlResponse(template, { status: 503, cacheControl: "no-store", isHead });
  response.headers.set("Retry-After", String(UPSTREAM_RETRY_SECONDS));
  return response;
}

function makeRedirectResponse(locationPath, status = 301) {
  return new Response(null, {
    status,
    headers: {
      Location: locationPath,
      "Cache-Control": "public, max-age=3600",
    },
  });
}

function logEdgeError(event, details) {
  try {
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        service: "komikumo-edge",
        event,
        ...details,
      }),
    );
  } catch {
    // ignore logger serialization failures
  }
}

async function fetchJsonWithTimeout(url, fetchImpl, timeoutMs = API_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      headers: { Accept: "application/json", "User-Agent": "Komikumo-Edge-SEO/1.0" },
      signal: controller.signal,
    });
    if (res.status === 404) {
      return { status: 404, data: null };
    }
    if (!res.ok) {
      logEdgeError("upstream_http_error", { url, status: res.status });
      return { status: res.status, data: null };
    }
    return { status: 200, data: await res.json() };
  } catch (err) {
    logEdgeError("upstream_fetch_failed", {
      url,
      error: err && typeof err.message === "string" ? err.message : String(err),
    });
    return { status: 0, data: null };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Looks up a work through the edge cache. Crawlers open many titles a minute, and without the cache
 * they would use up the API's rate limit and get 503. An older copy covers for a failing API.
 */
async function fetchWorkCached(workId, apiOrigin, fetchImpl, ctx) {
  const path = `/v1/works/${encodeURIComponent(workId)}`;
  const url = `${apiOrigin}${path}`;
  // Not the API's own address, where browsers could be given this long-lived copy.
  const cacheKey = `${SITE_ORIGIN}/__edge${path}`;
  const cache = typeof caches !== "undefined" ? caches.default : null;
  if (!cache) return fetchJsonWithTimeout(url, fetchImpl);
  const cached = await cache.match(cacheKey);
  const age = cached ? Date.now() - Number(cached.headers.get(WORK_CACHED_AT_HEADER)) : Infinity;
  if (age < WORK_FRESH_MS) return { status: 200, data: await cached.json() };

  const timeoutMs = cached ? WORK_REFRESH_TIMEOUT_MS : API_TIMEOUT_MS;
  const fresh = await fetchJsonWithTimeout(url, fetchImpl, timeoutMs);
  let update = null;
  if (fresh.status === 200) {
    const copy = Response.json(fresh.data, {
      headers: {
        "Cache-Control": `public, max-age=${WORK_STALE_SECONDS}`,
        [WORK_CACHED_AT_HEADER]: String(Date.now()),
      },
    });
    update = cache.put(cacheKey, copy);
  } else if (fresh.status === 404) {
    update = cache.delete(cacheKey);
  } else if (cached) {
    return { status: 200, data: await cached.json() };
  }
  if (update && ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(update);
  else await update;
  return fresh;
}

async function loadIndexTemplate(request, env) {
  const indexUrl = new URL("/", request.url);
  const res = await env.ASSETS.fetch(new Request(indexUrl.toString(), { method: "GET" }));
  if (!res.ok) return null;
  return res.text();
}

function buildWorkJsonLd(work, canonicalUrl, apiOrigin) {
  const synopsis = work.synopsis ? truncateText(work.synopsis, 300) : "";
  const schema = {
    "@context": "https://schema.org",
    "@type": "CreativeWorkSeries",
    name: work.canonicalTitle,
    url: canonicalUrl,
  };
  if (work.author) {
    schema.author = { "@type": "Person", name: work.author };
  }
  if (synopsis) {
    schema.description = synopsis;
  }
  const coverImage = work.coverUrl ? safeHttpsImage(work.coverUrl, apiOrigin) : DEFAULT_OG_IMAGE;
  if (coverImage !== DEFAULT_OG_IMAGE) {
    schema.image = coverImage;
  }
  if (Array.isArray(work.tags) && work.tags.length > 0) {
    schema.genre = work.tags.slice(0, 12);
  }
  if (
    typeof work.averageRating === "number" &&
    Number.isFinite(work.averageRating) &&
    work.averageRating > 0 &&
    typeof work.ratingCount === "number" &&
    work.ratingCount > 0
  ) {
    schema.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: Number(work.averageRating.toFixed(2)),
      bestRating: 5,
      worstRating: 1,
      ratingCount: work.ratingCount,
    };
  }
  return schema;
}

function buildWorkBodyHtml(work) {
  const metaParts = [];
  if (work.author) metaParts.push(`Penulis: ${work.author}`);
  if (work.releaseYear) metaParts.push(`Tahun: ${work.releaseYear}`);
  if (work.status) metaParts.push(`Status: ${work.status}`);
  if (typeof work.chapterCount === "number" && work.chapterCount > 0) {
    metaParts.push(`${work.chapterCount} chapter`);
  }
  const metaLine = metaParts.length > 0 ? `<p>${escapeHtml(metaParts.join(" · "))}</p>` : "";
  const synopsisClean = work.synopsis
    ? truncateText(work.synopsis, 600)
    : `Sinopsis, rating pembaca, dan diskusi per chapter untuk ${work.canonicalTitle} di katalog komunitas Komikumo.`;
  const tagsHtml =
    Array.isArray(work.tags) && work.tags.length > 0
      ? `<section><h2>Genre &amp; Tag</h2><ul>${work.tags
          .slice(0, 12)
          .map((tag) => `<li>${escapeHtml(tag)}</li>`)
          .join("")}</ul></section>`
      : "";
  return (
    `<main style="max-width:720px;margin:0 auto;padding:24px">` +
    `<h1>${escapeHtml(work.canonicalTitle)}</h1>` +
    metaLine +
    `<section><h2>Sinopsis</h2><p>${escapeHtml(synopsisClean)}</p></section>` +
    tagsHtml +
    NAV_LINKS_HTML +
    `</main>`
  );
}

function buildNotFoundBodyHtml(pathname) {
  return (
    `<main style="max-width:720px;margin:0 auto;padding:24px">` +
    `<h1>Halaman Tidak Ditemukan (404)</h1>` +
    `<p>Tautan <code>${escapeHtml(pathname)}</code> tidak tersedia di Komikumo. Kembali ke katalog komunitas atau jelajahi halaman utama di bawah.</p>` +
    NAV_LINKS_HTML +
    `</main>`
  );
}

function renderNotFoundResponse(template, pathname, isHead) {
  const html = applySeoToHtml(
    template,
    {
      title: "Halaman Tidak Ditemukan (404) — Komikumo",
      description: "Halaman yang Anda cari tidak ditemukan di katalog komunitas Komikumo.",
      robots: NOINDEX_ROBOTS,
      canonicalUrl: null,
      ogType: "website",
      ogImage: DEFAULT_OG_IMAGE,
      ogImageAlt: "Komikumo",
      jsonLd: null,
    },
    buildNotFoundBodyHtml(pathname),
  );
  return makeHtmlResponse(html, {
    status: 404,
    cacheControl: "public, max-age=60",
    noindex: true,
    isHead,
  });
}

async function handleWorkRoute(workId, search, template, apiOrigin, fetchImpl, ctx, isHead) {
  const { status, data } = await fetchWorkCached(workId, apiOrigin, fetchImpl, ctx);
  if (status === 404) {
    return renderNotFoundResponse(template, `/work/${workId}`, isHead);
  }
  if (status !== 200 || !data || !data.canonicalTitle) {
    return makeUpstreamErrorResponse(template, isHead);
  }
  if (data.workId && data.workId !== workId) {
    // Merged into another work.
    return makeRedirectResponse(`/work/${encodeURIComponent(data.workId)}${search}`, 301);
  }
  const noindex = data.noindex === true;
  const canonicalUrl = `${SITE_ORIGIN}/work/${encodeURIComponent(workId)}`;
  const fallbackDesc = `Baca sinopsis, rating pembaca, dan diskusi per chapter untuk ${data.canonicalTitle} di katalog komunitas Komikumo.`;
  const html = applySeoToHtml(
    template,
    {
      title: `${data.canonicalTitle} — Komikumo`,
      description: truncateText(data.synopsis || fallbackDesc, 160),
      robots: noindex ? NOINDEX_ROBOTS : INDEX_ROBOTS,
      canonicalUrl,
      ogType: "article",
      ogImage: safeHttpsImage(data.coverUrl, apiOrigin),
      ogImageAlt: `${data.canonicalTitle} — Komikumo`,
      jsonLd: buildWorkJsonLd(data, canonicalUrl, apiOrigin),
      routeWork: data,
    },
    buildWorkBodyHtml(data),
  );
  return makeHtmlResponse(html, {
    status: 200,
    cacheControl: "public, max-age=300, stale-while-revalidate=600",
    noindex,
    isHead,
  });
}

async function handleListRoute(slug, template, apiOrigin, fetchImpl, isHead) {
  const { status, data } = await fetchJsonWithTimeout(
    `${apiOrigin}/v1/lists/${encodeURIComponent(slug)}`,
    fetchImpl,
  );
  if (status === 404) {
    return renderNotFoundResponse(template, `/l/${slug}`, isHead);
  }
  if (status !== 200 || !data || !data.list) {
    return makeUpstreamErrorResponse(template, isHead);
  }
  const list = data.list;
  const items = Array.isArray(data.items) ? data.items : [];
  const isPrivateOrNsfw = Boolean(
    list.isNsfw || list.visibility === "unlisted" || list.visibility === "private",
  );
  const canonicalSlug = list.slug || slug;
  const canonicalUrl = `${SITE_ORIGIN}/l/${encodeURIComponent(canonicalSlug)}`;
  const title = `${list.title} — List Komikumo`;
  const fallbackDesc = list.ownerHandle
    ? `List kurasi oleh @${list.ownerHandle} di Komikumo (${items.length} judul).`
    : "List bacaan terkurasi di Komikumo.";
  const coverUrl = !list.isNsfw && Array.isArray(list.previewCovers) ? list.previewCovers[0] : null;
  const itemLines = items
    .slice(0, 30)
    .map((item) => {
      const itemTitle = item.canonicalTitle || item.title || item.workId;
      return item.workId
        ? `<li><a href="/work/${encodeURIComponent(item.workId)}">${escapeHtml(itemTitle)}</a></li>`
        : `<li>${escapeHtml(itemTitle)}</li>`;
    })
    .join("");
  const bodyHtml =
    `<main style="max-width:720px;margin:0 auto;padding:24px">` +
    `<h1>${escapeHtml(list.title)}</h1>` +
    `<p>${escapeHtml(list.description || fallbackDesc)}</p>` +
    (itemLines ? `<section><h2>Daftar Judul</h2><ul>${itemLines}</ul></section>` : "") +
    NAV_LINKS_HTML +
    `</main>`;
  const html = applySeoToHtml(
    template,
    {
      title,
      description: truncateText(list.description || fallbackDesc, 160),
      robots: isPrivateOrNsfw ? NOINDEX_ROBOTS : INDEX_ROBOTS,
      canonicalUrl,
      ogType: "article",
      ogImage: safeHttpsImage(coverUrl, apiOrigin),
      ogImageAlt: title,
      jsonLd: null,
    },
    bodyHtml,
  );
  return makeHtmlResponse(html, {
    status: 200,
    cacheControl: isPrivateOrNsfw
      ? "private, no-store"
      : "public, max-age=300, stale-while-revalidate=600",
    noindex: isPrivateOrNsfw,
    isHead,
  });
}

async function handleCreatorSeriesRoute(slug, template, apiOrigin, fetchImpl, isHead) {
  const { status, data } = await fetchJsonWithTimeout(
    `${apiOrigin}/v1/creators/series/${encodeURIComponent(slug)}`,
    fetchImpl,
  );
  if (status === 404) {
    return renderNotFoundResponse(template, `/creators/${slug}`, isHead);
  }
  if (status !== 200 || !data || !data.series) {
    return makeUpstreamErrorResponse(template, isHead);
  }
  const series = data.series;
  const isHidden = Boolean(series.isNsfw || series.visibility !== "published");
  const canonicalSlug = series.slug || slug;
  const canonicalUrl = `${SITE_ORIGIN}/creators/${encodeURIComponent(canonicalSlug)}`;
  const title = `${series.title} — Komikumo Creators`;
  const fallbackDesc = `Baca komik orisinal ${series.title} oleh @${series.authorHandle || "kreator"} di Komikumo Creators.`;
  const resolvedSeriesCover = isHidden
    ? DEFAULT_OG_IMAGE
    : safeHttpsImage(series.coverUrl, apiOrigin);
  const jsonLd = isHidden
    ? null
    : {
        "@context": "https://schema.org",
        "@type": "CreativeWorkSeries",
        name: series.title,
        url: canonicalUrl,
        ...(series.authorHandle
          ? { author: { "@type": "Person", name: series.authorHandle } }
          : {}),
        description: truncateText(series.synopsis || fallbackDesc, 300),
        ...(resolvedSeriesCover !== DEFAULT_OG_IMAGE ? { image: resolvedSeriesCover } : {}),
      };
  const bodyHtml =
    `<main style="max-width:720px;margin:0 auto;padding:24px">` +
    `<h1>${escapeHtml(series.title)}</h1>` +
    (series.authorHandle ? `<p>Kreator: @${escapeHtml(series.authorHandle)}</p>` : "") +
    `<section><h2>Sinopsis</h2><p>${escapeHtml(truncateText(series.synopsis || fallbackDesc, 600))}</p></section>` +
    NAV_LINKS_HTML +
    `</main>`;
  const html = applySeoToHtml(
    template,
    {
      title,
      description: truncateText(series.synopsis || fallbackDesc, 160),
      robots: isHidden ? NOINDEX_ROBOTS : INDEX_ROBOTS,
      canonicalUrl,
      ogType: "article",
      ogImage: resolvedSeriesCover,
      ogImageAlt: title,
      jsonLd,
    },
    bodyHtml,
  );
  return makeHtmlResponse(html, {
    status: 200,
    cacheControl: isHidden
      ? "private, no-store"
      : "public, max-age=300, stale-while-revalidate=600",
    noindex: isHidden,
    isHead,
  });
}

async function fetchDynamicSitemapEntries(apiOrigin, fetchImpl, page = 1) {
  // Fast path: single-query backend sitemap index when deployed.
  const endpoint = page > 1 ? `${apiOrigin}/v1/sitemap?page=${page}` : `${apiOrigin}/v1/sitemap`;
  const fast = await fetchJsonWithTimeout(endpoint, fetchImpl, 5000);
  if (fast.status === 200 && fast.data && Array.isArray(fast.data.works)) {
    return {
      works: fast.data.works,
      lists: Array.isArray(fast.data.lists) ? fast.data.lists : [],
      creatorSeries: Array.isArray(fast.data.creatorSeries) ? fast.data.creatorSeries : [],
      totalPages: Math.max(1, Number(fast.data.totalPages) || 1),
    };
  }
  if (page > 1) {
    return { works: [], lists: [], creatorSeries: [], totalPages: 1 };
  }

  // Zero-downtime fallback before /v1/sitemap deploys: paginate /v1/works in bounded parallel batches.
  const works = [];
  for (
    let batchStart = 0;
    batchStart < FALLBACK_WORKS_MAX_PAGES;
    batchStart += FALLBACK_WORKS_CONCURRENCY
  ) {
    const offsets = [];
    for (
      let i = 0;
      i < FALLBACK_WORKS_CONCURRENCY && batchStart + i < FALLBACK_WORKS_MAX_PAGES;
      i += 1
    ) {
      offsets.push((batchStart + i) * FALLBACK_WORKS_PAGE_SIZE);
    }
    const pages = await Promise.all(
      offsets.map((offset) =>
        fetchJsonWithTimeout(
          `${apiOrigin}/v1/works?limit=${FALLBACK_WORKS_PAGE_SIZE}&offset=${offset}`,
          fetchImpl,
          4000,
        ),
      ),
    );
    let reachedEnd = false;
    for (const p of pages) {
      if (p.status !== 200 || !p.data || !Array.isArray(p.data.works)) {
        reachedEnd = true;
        break;
      }
      for (const item of p.data.works) {
        if (item && typeof item.workId === "string" && item.workId.trim()) {
          works.push({ workId: item.workId.trim(), updatedAtMs: item.updatedAtMs ?? null });
        }
      }
      if (p.data.works.length < FALLBACK_WORKS_PAGE_SIZE) {
        reachedEnd = true;
        break;
      }
    }
    if (reachedEnd) break;
  }

  const [listsRes, creatorsRes] = await Promise.all([
    fetchJsonWithTimeout(`${apiOrigin}/v1/lists?limit=60`, fetchImpl, 3000),
    fetchJsonWithTimeout(`${apiOrigin}/v1/creators/series`, fetchImpl, 3000),
  ]);
  const lists =
    listsRes.status === 200 && Array.isArray(listsRes.data?.lists)
      ? listsRes.data.lists
          .filter((l) => l && l.slug && l.visibility === "public" && !l.isNsfw)
          .map((l) => ({ slug: l.slug, updatedAtMs: l.updatedAtMs ?? null }))
      : [];
  const creatorSeries =
    creatorsRes.status === 200 && Array.isArray(creatorsRes.data?.series)
      ? creatorsRes.data.series
          .filter((s) => s && s.slug && s.visibility === "published" && !s.isNsfw)
          .map((s) => ({ slug: s.slug, updatedAtMs: s.updatedAtMs ?? null }))
      : [];

  return { works, lists, creatorSeries, totalPages: 1 };
}

function buildSitemapEntryXml(loc, lastmod, changefreq, priority) {
  return (
    `  <url>\n` +
    `    <loc>${escapeXml(loc)}</loc>\n` +
    (lastmod ? `    <lastmod>${escapeXml(lastmod)}</lastmod>\n` : "") +
    `    <changefreq>${changefreq}</changefreq>\n` +
    `    <priority>${priority}</priority>\n` +
    `  </url>`
  );
}

function makeXmlResponse(xml, isHead) {
  const headers = {
    "Content-Type": "application/xml; charset=utf-8",
    "Cache-Control": `public, max-age=${SITEMAP_CACHE_SECONDS}, s-maxage=${SITEMAP_CACHE_SECONDS}`,
    "X-Content-Type-Options": "nosniff",
  };
  return new Response(isHead ? null : xml, { status: 200, headers });
}

function buildSitemapIndexXml(totalPages) {
  const entries = [`  <sitemap>\n    <loc>${SITE_ORIGIN}/sitemap-static.xml</loc>\n  </sitemap>`];
  for (let p = 1; p <= totalPages; p += 1) {
    entries.push(`  <sitemap>\n    <loc>${SITE_ORIGIN}/sitemap-works-${p}.xml</loc>\n  </sitemap>`);
  }
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `${entries.join("\n")}\n</sitemapindex>\n`
  );
}

async function handleStaticSitemapRoute(request, env, apiOrigin, fetchImpl, isHead) {
  const staticRes = await env.ASSETS.fetch(
    new Request(new URL("/sitemap.xml", request.url).toString(), { method: "GET" }),
  );
  const staticXml = staticRes.ok ? await staticRes.text() : "";
  const seen = new Set();
  for (const match of staticXml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    seen.add(match[1]);
  }
  const dynamic = await fetchDynamicSitemapEntries(apiOrigin, fetchImpl, 1);
  const extraBlocks = [];
  for (const list of dynamic.lists) {
    if (seen.size >= MAX_SITEMAP_URLS) break;
    if (!list || !list.slug) continue;
    const loc = `${SITE_ORIGIN}/l/${encodeURIComponent(list.slug)}`;
    if (seen.has(loc)) continue;
    seen.add(loc);
    extraBlocks.push(buildSitemapEntryXml(loc, formatIsoDate(list.updatedAtMs), "weekly", "0.7"));
  }
  for (const series of dynamic.creatorSeries) {
    if (seen.size >= MAX_SITEMAP_URLS) break;
    if (!series || !series.slug) continue;
    const loc = `${SITE_ORIGIN}/creators/${encodeURIComponent(series.slug)}`;
    if (seen.has(loc)) continue;
    seen.add(loc);
    extraBlocks.push(buildSitemapEntryXml(loc, formatIsoDate(series.updatedAtMs), "weekly", "0.8"));
  }
  let finalXml = staticXml;
  if (extraBlocks.length > 0 && /<\/urlset>\s*$/i.test(staticXml)) {
    finalXml = staticXml.replace(/<\/urlset>\s*$/i, `${extraBlocks.join("\n")}\n</urlset>\n`);
  } else if (!finalXml) {
    finalXml =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
      `${extraBlocks.join("\n")}\n</urlset>\n`;
  }
  return makeXmlResponse(finalXml, isHead);
}

async function handleWorksSitemapPageRoute(page, apiOrigin, fetchImpl, isHead) {
  const dynamic = await fetchDynamicSitemapEntries(apiOrigin, fetchImpl, page);
  if (page < 1 || page > dynamic.totalPages || dynamic.works.length === 0) {
    return new Response(isHead ? null : "Not Found", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": NOINDEX_ROBOTS },
    });
  }
  const seen = new Set();
  const blocks = [];
  for (const work of dynamic.works) {
    if (seen.size >= MAX_SITEMAP_URLS) break;
    if (!work || !work.workId) continue;
    const loc = `${SITE_ORIGIN}/work/${encodeURIComponent(work.workId)}`;
    if (seen.has(loc)) continue;
    seen.add(loc);
    blocks.push(buildSitemapEntryXml(loc, formatIsoDate(work.updatedAtMs), "weekly", "0.75"));
  }
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `${blocks.join("\n")}\n</urlset>\n`;
  return makeXmlResponse(xml, isHead);
}

async function handleSitemapRoute(request, env, ctx, apiOrigin, fetchImpl, isHead) {
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const cacheKey = new Request(`${SITE_ORIGIN}/sitemap.xml`, { method: "GET" });
  if (cache) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      return isHead
        ? new Response(null, { status: cached.status, headers: cached.headers })
        : cached;
    }
  }

  const dynamic = await fetchDynamicSitemapEntries(apiOrigin, fetchImpl, 1);
  if (dynamic.totalPages > 1) {
    const indexXml = buildSitemapIndexXml(dynamic.totalPages);
    const response = makeXmlResponse(indexXml, false);
    if (cache) {
      const putPromise = cache.put(cacheKey, response.clone());
      if (ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(putPromise);
      } else {
        await putPromise;
      }
    }
    return isHead ? new Response(null, { status: 200, headers: response.headers }) : response;
  }

  const staticRes = await env.ASSETS.fetch(
    new Request(new URL("/sitemap.xml", request.url).toString(), { method: "GET" }),
  );
  const staticXml = staticRes.ok ? await staticRes.text() : "";
  const seen = new Set();
  for (const match of staticXml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    seen.add(match[1]);
  }

  const extraBlocks = [];

  for (const work of dynamic.works) {
    if (seen.size >= MAX_SITEMAP_URLS) break;
    if (!work || !work.workId) continue;
    const loc = `${SITE_ORIGIN}/work/${encodeURIComponent(work.workId)}`;
    if (seen.has(loc)) continue;
    seen.add(loc);
    extraBlocks.push(buildSitemapEntryXml(loc, formatIsoDate(work.updatedAtMs), "weekly", "0.75"));
  }
  for (const list of dynamic.lists) {
    if (seen.size >= MAX_SITEMAP_URLS) break;
    if (!list || !list.slug) continue;
    const loc = `${SITE_ORIGIN}/l/${encodeURIComponent(list.slug)}`;
    if (seen.has(loc)) continue;
    seen.add(loc);
    extraBlocks.push(buildSitemapEntryXml(loc, formatIsoDate(list.updatedAtMs), "weekly", "0.7"));
  }
  for (const series of dynamic.creatorSeries) {
    if (seen.size >= MAX_SITEMAP_URLS) break;
    if (!series || !series.slug) continue;
    const loc = `${SITE_ORIGIN}/creators/${encodeURIComponent(series.slug)}`;
    if (seen.has(loc)) continue;
    seen.add(loc);
    extraBlocks.push(buildSitemapEntryXml(loc, formatIsoDate(series.updatedAtMs), "weekly", "0.8"));
  }

  let finalXml = staticXml;
  if (extraBlocks.length > 0 && /<\/urlset>\s*$/i.test(staticXml)) {
    finalXml = staticXml.replace(/<\/urlset>\s*$/i, `${extraBlocks.join("\n")}\n</urlset>\n`);
  } else if (!finalXml) {
    finalXml =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
      `${extraBlocks.join("\n")}\n</urlset>\n`;
  }

  const response = makeXmlResponse(finalXml, false);

  if (cache && extraBlocks.length > 0) {
    const putPromise = cache.put(cacheKey, response.clone());
    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(putPromise);
    } else {
      await putPromise;
    }
  }

  return isHead ? new Response(null, { status: 200, headers: response.headers }) : response;
}

export async function handleEdgeRequest(request, env, ctx, fetchImpl = fetch) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return env.ASSETS.fetch(request);
  }
  const isHead = request.method === "HEAD";
  const url = new URL(request.url);
  const pathname = url.pathname;
  const apiOrigin = (env && env.API_ORIGIN) || DEFAULT_API_ORIGIN;

  if (pathname === "/sitemap.xml") {
    return handleSitemapRoute(request, env, ctx, apiOrigin, fetchImpl, isHead);
  }
  if (pathname === "/sitemap-static.xml") {
    return handleStaticSitemapRoute(request, env, apiOrigin, fetchImpl, isHead);
  }
  const sitemapWorksMatch = pathname.match(/^\/sitemap-works-(\d+)\.xml$/);
  if (sitemapWorksMatch) {
    const page = Number.parseInt(sitemapWorksMatch[1], 10);
    return handleWorksSitemapPageRoute(page, apiOrigin, fetchImpl, isHead);
  }

  if (TRAILING_SLASH_STATIC_PAGES.has(pathname)) {
    return makeRedirectResponse(`${pathname.slice(0, -1)}${url.search}`, 301);
  }
  if (STATIC_REDIRECTS.has(pathname)) {
    return makeRedirectResponse(`${STATIC_REDIRECTS.get(pathname)}${url.search}`, 301);
  }

  const legacyListMatch = pathname.match(/^\/lists\/([^/]+)\/?$/);
  if (legacyListMatch) {
    return makeRedirectResponse(`/l/${legacyListMatch[1]}${url.search}`, 301);
  }

  const template = await loadIndexTemplate(request, env);
  if (!template) {
    return env.ASSETS.fetch(request);
  }

  if (pathname === "/") {
    const html = applySeoToHtml(
      template,
      {
        title: "Komikumo — Baca & Sinkronkan Manga, Manhwa, Manhua Lintas Perangkat",
        description:
          "Komikumo (sebelumnya MSync): katalog komunitas Manga, Manhwa & Manhua, rating dan diskusi per chapter, karya kreator orisinal, serta sinkronisasi baca zero-server di Android, Desktop, dan Web.",
        robots: INDEX_ROBOTS,
        canonicalUrl: `${SITE_ORIGIN}/`,
        ogType: "website",
        ogImage: DEFAULT_OG_IMAGE,
        ogImageAlt: "Komikumo — Manga, Manhwa, Manhua Community Catalog & Multi-Device Sync",
        jsonLd: null,
      },
      null,
    );
    return makeHtmlResponse(html, {
      status: 200,
      cacheControl: "public, max-age=0, must-revalidate",
      isHead,
    });
  }

  if (pathname === "/library" || pathname === "/library/" || pathname === "/library.html") {
    const html = applySeoToHtml(
      template,
      {
        title: "Pustakaku — Komikumo",
        description: "Lacak status baca dan progres chapter pribadi milikmu di Komikumo.",
        robots: NOINDEX_ROBOTS,
        canonicalUrl: `${SITE_ORIGIN}/library`,
        ogType: "website",
        ogImage: DEFAULT_OG_IMAGE,
        ogImageAlt: "Komikumo",
        jsonLd: null,
      },
      null,
    );
    return makeHtmlResponse(html, {
      status: 200,
      cacheControl: "private, no-store",
      noindex: true,
      isHead,
    });
  }

  if (pathname === "/admin" || pathname === "/admin/") {
    const html = applySeoToHtml(
      template,
      {
        title: "Admin — Komikumo",
        description: "Ringkasan komentar, unduhan, dan telemetri untuk admin Komikumo.",
        robots: NOINDEX_ROBOTS,
        canonicalUrl: `${SITE_ORIGIN}/admin`,
        ogType: "website",
        ogImage: DEFAULT_OG_IMAGE,
        ogImageAlt: "Komikumo",
        jsonLd: null,
      },
      null,
    );
    return makeHtmlResponse(html, {
      status: 200,
      cacheControl: "private, no-store",
      noindex: true,
      isHead,
    });
  }

  const workMatch = pathname.match(/^\/work\/([^/]+)\/?$/);
  if (workMatch) {
    if (pathname.endsWith("/")) {
      return makeRedirectResponse(`/work/${workMatch[1]}${url.search}`, 301);
    }
    let workId;
    try {
      workId = decodeURIComponent(workMatch[1]);
    } catch {
      return renderNotFoundResponse(template, pathname, isHead);
    }
    return handleWorkRoute(workId, url.search, template, apiOrigin, fetchImpl, ctx, isHead);
  }

  const listMatch = pathname.match(/^\/l\/([^/]+)\/?$/);
  if (listMatch) {
    if (pathname.endsWith("/")) {
      return makeRedirectResponse(`/l/${listMatch[1]}${url.search}`, 301);
    }
    let slug;
    try {
      slug = decodeURIComponent(listMatch[1]);
    } catch {
      return renderNotFoundResponse(template, pathname, isHead);
    }
    return handleListRoute(slug, template, apiOrigin, fetchImpl, isHead);
  }

  const creatorMatch = pathname.match(/^\/creators\/([^/]+)\/?$/);
  if (creatorMatch) {
    if (pathname.endsWith("/")) {
      return makeRedirectResponse(`/creators/${creatorMatch[1]}${url.search}`, 301);
    }
    let slug;
    try {
      slug = decodeURIComponent(creatorMatch[1]);
    } catch {
      return renderNotFoundResponse(template, pathname, isHead);
    }
    return handleCreatorSeriesRoute(slug, template, apiOrigin, fetchImpl, isHead);
  }

  return renderNotFoundResponse(template, pathname, isHead);
}

export default {
  async fetch(request, env, ctx) {
    return handleEdgeRequest(request, env, ctx);
  },
};
