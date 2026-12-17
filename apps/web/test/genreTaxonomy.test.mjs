import test from "node:test";
import assert from "node:assert/strict";
import {
  getSearchKeywordsForTag,
  normalizeTagKey,
  resolveSubGenres,
} from "../src/lib/genreTaxonomy.ts";

test("resolveSubGenres merges live co-occurring counts with curated sub-genres like Sports -> Football", () => {
  const sportsSubs = resolveSubGenres("sports", [
    { tag: "football", count: 4 },
    { tag: "action", count: 12 },
    { tag: "boxing", count: 2 },
  ]);

  // Live specific sub-genres rise to the top with their live counts
  assert.equal(sportsSubs[0].tag, "football");
  assert.equal(sportsSubs[0].count, 4);
  assert.equal(sportsSubs[1].tag, "boxing");
  assert.equal(sportsSubs[1].count, 2);

  // Broad parent tag 'action' is not promoted above specific sports sub-genres
  assert.ok(sportsSubs.some((s) => s.tag === "basketball"));
  assert.ok(sportsSubs.some((s) => s.tag === "volleyball"));
  assert.ok(!sportsSubs.some((s) => s.tag === "sports"));
});

test("normalizeTagKey unifies hyphens and spaces and keywords support ID/EN search", () => {
  assert.equal(normalizeTagKey("Martial-Arts"), "martial arts");
  assert.equal(normalizeTagKey("slice_of_life"), "slice of life");
  const footballKw = getSearchKeywordsForTag("football");
  assert.ok(footballKw.includes("soccer"));
  assert.ok(footballKw.includes("sepak bola"));
});
