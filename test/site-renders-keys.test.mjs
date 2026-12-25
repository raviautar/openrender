// Your renders on the site by keyboard (site/app/(app)/renders/along.mjs): which card an arrow, Home or End goes to, and that
// it goes from the same part of a card to the same part of the next; the page takes a dropped link's words from the app's own file.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { nextCard, partOf } from "../site/app/(app)/renders/along.mjs";
import { LINK_DROP_SAID, outsideLink } from "../viewer/link-drop.js";

// (as a browser gives them: the numbers aren't the rectangle's own properties, so a copy of one has none)
class Rect { #t; #l; constructor(t, l) { this.#t = t; this.#l = l; } get top() { return this.#t; } get left() { return this.#l; } }
const at = (rows, width = 300) => rows.flatMap((n, r) => Array.from({ length: n }, (_, k) => new Rect(r * 200, k * width)));
const keys = (key, i, cards) => nextCard(key, i, cards);

test("in a grid: a card on or back, the one above or below, the first and the last; nothing past the ends", () => {
  const g = at([4, 4, 2]);
  assert.deepEqual([keys("ArrowRight", 0, g), keys("ArrowRight", 3, g), keys("ArrowLeft", 4, g), keys("ArrowDown", 1, g), keys("ArrowUp", 9, g)], [1, 4, 3, 5, 5]);
  assert.equal(keys("ArrowDown", 7, g), 9, "a shorter last row: its nearest card");
  assert.deepEqual([keys("Home", 6, g), keys("End", 6, g)], [0, 9]);
  assert.deepEqual([keys("ArrowLeft", 0, g), keys("ArrowRight", 9, g), keys("ArrowDown", 8, g), keys("ArrowUp", 2, g), keys("Home", 0, g), keys("End", 9, g), keys("ArrowDown", -1, g)], Array(7).fill(null));
});

test("one under the other, as in the list or on a phone: down and up", () => {
  const l = at([1, 1, 1]);
  assert.deepEqual([keys("ArrowDown", 0, l), keys("ArrowUp", 2, l), keys("ArrowDown", 2, l), keys("End", 0, l)], [1, 1, null, 2]);
  assert.equal(keys("ArrowDown", 0, at([1])), null);
});

test("from the same part to the same part: the card, its box, its menu's button; from a field in it, nowhere", () => {
  const el = (...sel) => ({ closest: (s) => (sel.includes(s) ? {} : null) });
  assert.deepEqual([partOf(el(".app-open")), partOf(el(".app-pick")), partOf(el("[data-menu]")), partOf(el()), partOf(null)], [".app-open", ".app-pick", "[data-menu]", null, null]);
});

test("a link from another page let go on it: held back, with the app's own words", () => {
  const src = fs.readFileSync(new URL("../site/app/(app)/import-file.tsx", import.meta.url), "utf8");
  assert.match(src, /"\/viewer\/link-drop\.js"/);
  assert.match(src, /outsideLink\(e\)\) saying\.current\(links\.LINK_DROP_SAID\)/);
  assert.match(LINK_DROP_SAID, /copy it and paste it/);
  assert.equal(outsideLink({ dataTransfer: { types: ["text/uri-list", "text/plain"] } }), true);
  assert.equal(outsideLink({ dataTransfer: { types: ["Files", "text/uri-list"] } }), false);
});
