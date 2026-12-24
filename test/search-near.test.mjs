// A name a slip away from the words typed is found when nothing has them as typed (lib/search.mjs nearName), and the
// palette says so above it (viewer/palette.js rowsFor). Made-up names.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nearName } from "../lib/search.mjs";
import { rowsFor } from "../viewer/palette.js";

test("one slip, a swap, a plural, two slips in a long word: near; another word or a phrase: not", () => {
  for (const [title, q] of [["Sourdough starter log", "sordough"], ["Croissant recipe trials", "croisant"], ["Quarterly loaves review", "loaf"], ["Shop sign ideas", "sing"], ["Monthly bread sales", "bread sael"], ["Weekend shift rota", "rot"], ["Bakery opening plan", "bakrey opning"], ["Quarterly loaves review", "quartrely"]])
    assert.ok(nearName(title, q.split(" ")), `${q} is near ${title}`);
  for (const [title, q] of [["Bakery opening plan", "banana"], ["Flour supplier notes", "flower"], ["Weekend shift rota", "otq"], ["Sourdough starter log", "sordough lemon"], ["Sourdough starter log", "sordough starter"]])
    assert.ok(!nearName(title, q === "sordough starter" ? ["sordough starter"] : q.split(" ")), `${q} isn't near ${title}`);
});

test("the palette heads near names with what was typed", () => {
  const a = { id: "a1", title: "Sourdough starter log", type: "doc", url: "/a/a1" };
  const rows = rowsFor("sordough", { found: { results: [{ ...a, near: true, hits: [] }] } });
  assert.equal(rows[0].head, "Nothing has “sordough”; names close to it");
  assert.equal(rowsFor("starter", { found: { results: [{ ...a, hits: [] }] } })[0].head, "Renders");
});
