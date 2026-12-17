import test from "node:test";
import assert from "node:assert/strict";
import { parseInlineSpoilers } from "../src/lib/spoiler.ts";

test("parseInlineSpoilers splits plain text and ~!spoiler!~ spans cleanly", () => {
  assert.deepEqual(parseInlineSpoilers("Biasa saja tanpa spoiler."), [
    { type: "text", content: "Biasa saja tanpa spoiler." },
  ]);

  assert.deepEqual(
    parseInlineSpoilers(
      "Plot twist di ch 50: ~!Musashi kalah dulu!~ lalu bangkit lagi ~!di arc Kyoto!~.",
    ),
    [
      { type: "text", content: "Plot twist di ch 50: " },
      { type: "spoiler", content: "Musashi kalah dulu" },
      { type: "text", content: " lalu bangkit lagi " },
      { type: "spoiler", content: "di arc Kyoto" },
      { type: "text", content: "." },
    ],
  );

  // Unclosed delimiter stays plain text
  assert.deepEqual(parseInlineSpoilers("Hati-hati ~!belum ditutup"), [
    { type: "text", content: "Hati-hati ~!belum ditutup" },
  ]);
});
