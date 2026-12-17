import test from "node:test";
import assert from "node:assert/strict";
import {
  getSearchKeywordsForTag,
  normalizeTagKey,
  resolveSubGenres,
} from "../src/lib/genreTaxonomy.ts";
import { cleanSynopsisParagraphs } from "../src/lib/formatSynopsis.ts";

test("resolveSubGenres returns only populated sub-genres ordered with curated tags first", () => {
  const sportsSubs = resolveSubGenres("sports", [
    { tag: "football", count: 4 },
    { tag: "action", count: 12 },
    { tag: "boxing", count: 2 },
    { tag: "school life", count: 5 },
    { tag: "volleyball", count: 0 },
  ]);

  // Curated live sub-genres (football, boxing) rise ahead of generic tags; 0-count tags are omitted
  assert.equal(sportsSubs[0].tag, "football");
  assert.equal(sportsSubs[0].count, 4);
  assert.equal(sportsSubs[1].tag, "boxing");
  assert.equal(sportsSubs[1].count, 2);
  assert.equal(sportsSubs[2].tag, "school life");
  assert.equal(sportsSubs[2].count, 5);
  assert.ok(!sportsSubs.some((s) => s.count === 0));
  assert.ok(!sportsSubs.some((s) => s.tag === "sports"));
});

test("normalizeTagKey unifies hyphens and spaces and keeps parent keywords clean", () => {
  assert.equal(normalizeTagKey("Martial-Arts"), "martial arts");
  assert.equal(normalizeTagKey("slice_of_life"), "slice of life");
  const footballKw = getSearchKeywordsForTag("football");
  assert.ok(footballKw.includes("soccer"));
  assert.ok(footballKw.includes("sepak bola"));
  // Shounen must not leak 'sports' keyword so searching 'sport' ranks Sports #1
  assert.ok(!getSearchKeywordsForTag("shounen").includes("sports"));
});

test("cleanSynopsisParagraphs strips raw markdown metadata and links cleanly", () => {
  const raw =
    "**Year:** 2020 · **Views:** 147.9K --- Chiikawa is a *small* and **cute** creature.\n\n*Note: Won award.* **Links:** - [AniList](https://anilist.co/manga/140855) **Alternative Names:** - ちいかわ";
  const paras = cleanSynopsisParagraphs(raw);
  assert.equal(paras.length, 2);
  assert.equal(paras[0], "Chiikawa is a small and cute creature.");
  assert.equal(paras[1], "Note: Won award.");
});
