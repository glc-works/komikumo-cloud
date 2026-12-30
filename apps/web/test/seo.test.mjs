import test from "node:test";
import assert from "node:assert/strict";
import { buildFaqJsonLd, buildRouteSeo, SITE_ORIGIN } from "../src/lib/seo.ts";

test("buildRouteSeo generates localized titles, canonicals, and OG images per route", () => {
  const homeId = buildRouteSeo({ page: "community", lang: "id" });
  assert.equal(homeId.canonicalUrl, `${SITE_ORIGIN}/`);
  assert.equal(homeId.ogImage, `${SITE_ORIGIN}/assets/og-card.png`);
  assert.match(homeId.title, /Komikumo.*Manga.*Manhwa.*Manhua/i);
  assert.match(homeId.description, /Komikumo/i);

  const homeEn = buildRouteSeo({ page: "community", lang: "en" });
  assert.equal(homeEn.ogImage, `${SITE_ORIGIN}/assets/og-card-en.png`);
  assert.equal(homeEn.ogLocale, "en_US");
  assert.match(homeEn.description, /Komikumo/i);

  const downloadEn = buildRouteSeo({ page: "download", lang: "en" });
  assert.equal(downloadEn.canonicalUrl, `${SITE_ORIGIN}/download`);
  assert.match(downloadEn.title, /Download Komikumo/);

  const library = buildRouteSeo({ page: "library", lang: "en" });
  assert.equal(library.robots, "noindex, nofollow");

  const admin = buildRouteSeo({ page: "admin", lang: "id" });
  assert.equal(admin.robots, "noindex, nofollow");
});

test("buildRouteSeo emits FAQPage JSON-LD with Komikumo name origin on /faq", () => {
  const faqEn = buildRouteSeo({ page: "faq", lang: "en" });
  assert.equal(faqEn.canonicalUrl, `${SITE_ORIGIN}/faq`);
  assert.ok(faqEn.jsonLd);
  assert.equal(faqEn.jsonLd["@type"], "FAQPage");

  const entities = faqEn.jsonLd.mainEntity;
  assert.ok(Array.isArray(entities) && entities.length >= 7);
  assert.match(entities[0].name, /Komikumo/i);
  assert.match(entities[0].acceptedAnswer.text, /Komikumo/i);
  assert.match(entities[0].acceptedAnswer.text, /Manga, Manhwa, Manhua/i);

  const faqId = buildFaqJsonLd("id");
  assert.match(faqId.mainEntity[0].acceptedAnswer.text, /Komikumo/i);
  assert.match(faqId.mainEntity[0].acceptedAnswer.text, /Manga, Manhwa, Manhua/i);
});

test("buildRouteSeo emits CreativeWorkSeries JSON-LD with AggregateRating on /work/:id", () => {
  const workSeo = buildRouteSeo({
    page: "community",
    lang: "en",
    selectedWork: {
      workId: "msw_demo1",
      title: "Solo Test Chronicle",
      author: "A. Author",
      synopsis: "A gripping fantasy manhwa adventure.",
      coverUrl: "https://cdn.example.org/cover.jpg",
      genres: ["Action", "Fantasy"],
      avgRating: 4.85,
      ratingCount: 42,
    },
  });
  assert.equal(workSeo.canonicalUrl, `${SITE_ORIGIN}/work/msw_demo1`);
  assert.equal(workSeo.ogType, "article");
  assert.equal(workSeo.ogImage, "https://cdn.example.org/cover.jpg");
  assert.ok(workSeo.jsonLd);
  assert.equal(workSeo.jsonLd["@type"], "CreativeWorkSeries");
  assert.deepEqual(workSeo.jsonLd.aggregateRating, {
    "@type": "AggregateRating",
    ratingValue: 4.85,
    bestRating: 5,
    worstRating: 1,
    ratingCount: 42,
  });
});

test("/work/:id keeps the mirrored cover and a synopsis without Markdown once the app renders", () => {
  const seo = buildRouteSeo({
    page: "community",
    lang: "id",
    selectedWork: {
      workId: "wrk_1",
      title: "Mirrored",
      synopsis: "**Year:** 2020\n---\nA **quiet** hero.",
      coverUrl: "/v1/media/covers/cov_1",
    },
  });
  assert.equal(seo.ogImage, "https://api.komikumo.com/v1/media/covers/cov_1");
  assert.equal(seo.jsonLd.image, "https://api.komikumo.com/v1/media/covers/cov_1");
  assert.equal(seo.description, "A quiet hero.");
  assert.equal(seo.jsonLd.description, "A quiet hero.");
});
