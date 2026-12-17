import test from "node:test";
import assert from "node:assert/strict";
import { formatTagLabel } from "../src/lib/formatTag.ts";

test("formatTagLabel turns hyphenated lowercase tag slugs into editorial labels", () => {
  assert.equal(formatTagLabel("action"), "Action");
  assert.equal(formatTagLabel("slice-of-life"), "Slice of Life");
  assert.equal(formatTagLabel("martial-arts"), "Martial Arts");
  assert.equal(formatTagLabel("sci-fi"), "Sci-Fi");
  assert.equal(formatTagLabel("dark-fantasy"), "Dark Fantasy");
  assert.equal(formatTagLabel("school-life"), "School Life");
  assert.equal(formatTagLabel("crazy-mc"), "Crazy MC");
});
