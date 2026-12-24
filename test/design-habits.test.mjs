// A design by Figma habits, in the file (viewer/board-edits.js): ⌘D puts a card's copy beside it in the artboard, below
// when there's no room, and on the copy again the same step, a row going on under itself (cards in a grid), or the step
// he gave the copy by moving it; ⌥-drag puts the copy where it was let go; a link to another artboard keeps the look; a
// box or a picture becomes a link as a whole; the colours an artboard uses, and one of them changed everywhere in it.
// Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as B from "../viewer/board-source.js";
import { elementEdits, linkWords, linkWhole, coloursOf, recolour, duplicateSpot } from "../viewer/board-edits.js";

const board = (body) => `<!doctype html>\n<html><head><meta charset="utf-8"></head><body><x-dc>${body}</x-dc></body></html>\n`;
const card = (l, t, bg = "#e4e7ee") => `<div data-oa-shape="rect" style="position: absolute; left: ${l}px; top: ${t}px; margin: 0; width: 141px; height: 115px; background: ${bg}"></div>`;
const apply = (text, r) => B.applyEdits(text, r.edits).text;
const places = (text) => [...text.matchAll(/left: (-?\d+)px; top: (-?\d+)px/g)].map((m) => [+m[1], +m[2]]);

test("⌘D on a card: beside it, then on the copy the same step, and a row with no room left goes on under it", () => {
  let t = board(card(29, 101)), at = [0, 0], last = null;
  const room = [390, 844];
  for (let n = 0; n < 4; n++) {
    const r = elementEdits(t, at, "duplicate", last ? { last, beside: 16, room } : { beside: 16, room });
    t = apply(t, r);
    at = r.select;
    last = r.placed;
  }
  assert.deepEqual(places(t), [[29, 101], [186, 101], [29, 232], [186, 232], [29, 363]]);
});

test("⌘D with no room beside goes below; none below either: a little off; nothing asked (a deck's own way aside): in place", () => {
  const wide = board(card(200, 101));
  assert.deepEqual(places(apply(wide, elementEdits(wide, [0, 0], "duplicate", { beside: 16, room: [390, 844] }))), [[200, 101], [200, 232]]);
  const full = board(card(200, 700));
  assert.deepEqual(places(apply(full, elementEdits(full, [0, 0], "duplicate", { beside: 16, room: [390, 844] }))), [[200, 700], [216, 716]]);
  assert.deepEqual(places(apply(full, elementEdits(full, [0, 0], "duplicate"))), [[200, 700], [200, 700]]);
});

test("a copy he moved sets the step for the next ⌘D; ⌥-drag puts the copy where it was let go", () => {
  let t = board(card(29, 101));
  const r1 = elementEdits(t, [0, 0], "duplicate", { beside: 16, room: [390, 844] });
  t = apply(t, r1);
  // the copy moved down by hand (from 186,101 to 29,300)
  t = t.replace("left: 186px; top: 101px", "left: 29px; top: 300px");
  const r2 = elementEdits(t, r1.select, "duplicate", { last: r1.placed, beside: 16, room: [390, 844] });
  assert.deepEqual(places(apply(t, r2)), [[29, 101], [29, 300], [29, 499]]);
  const r3 = elementEdits(board(card(29, 101)), [0, 0], "duplicate", { to: { left: 60, top: 400 } });
  assert.deepEqual(places(apply(board(card(29, 101)), r3)), [[29, 101], [60, 400]]);
  assert.deepEqual(r3.placed.step, { dx: 31, dy: 299 });
});

test("a link to another artboard keeps the words' look; an address looks like a link; a box is a link as a whole", () => {
  const t = board(`<p style="color: #111827">Join the swap</p>${card(29, 101)}`);
  assert.match(apply(t, linkWords(t, [0, 0], "#play-List.dc.html", { plain: true })), /<p style="color: #111827"><a href="#play-List.dc.html" style="color: inherit; text-decoration: none">Join the swap<\/a><\/p>/);
  assert.match(apply(t, linkWords(t, [0, 0], "https://example.com")), /<a href="https:\/\/example.com">Join the swap<\/a>/);
  const r = linkWhole(t, [0, 1], "#play-List.dc.html");
  const linked = apply(t, r);
  assert.match(linked, /<a href="#play-List.dc.html" style="color: inherit; text-decoration: none"><div data-oa-shape="rect"/);
  assert.deepEqual(r.select, [0, 1, 0], "the box stays what is selected");
  // to another, and taken off again
  assert.match(apply(linked, linkWhole(linked, [0, 1, 0], "#play-Home.dc.html")), /<a href="#play-Home.dc.html"/);
  assert.equal(apply(linked, linkWhole(linked, [0, 1, 0], "")), t);
});

test("the colours an artboard uses, most used first, and one changed in every element that has it", () => {
  const t = board(`<h1 style="color: #111827">Seed swap</h1>${card(29, 101, "#E4E7EE")}${card(186, 101, "#e4e7ee")}<p style="color: #111827; border: 1px solid #fff">x</p>`);
  assert.deepEqual(coloursOf(t).map((c) => [c.colour, c.n]), [["#111827", 2], ["#E4E7EE", 2], ["#fff", 1]]);
  const r = recolour(t, "#e4e7ee", "#30a46c");
  assert.equal(r.edits.length, 2);
  const after = apply(t, r);
  assert.deepEqual(coloursOf(after).map((c) => [c.colour, c.n]), [["#111827", 2], ["#30a46c", 2], ["#fff", 1]]);
  assert.match(after, /Seed swap/);
  assert.deepEqual(recolour(t, "#ffffff", "#000").edits.length, 1, "#fff is #ffffff");
});

test("an artboard grown over others goes to the nearest clear spot: in place when clear, else right of its row", () => {
  const others = [{ x: 0, y: 0, w: 390, h: 844 }, { x: 470, y: 0, w: 390, h: 844 }];
  // grown in place to a desktop at -407: it would cover both; the spot right of the row
  const u = { x: -407, y: 178, w: 1440, h: 900 }, from = { ...u, x: u.x - u.w - 80 };
  const { dx, dy } = duplicateSpot(from, others, 80);
  assert.deepEqual([from.x + dx, from.y + dy], [940, 178]);
  // where it is clear: it stays
  const v = { x: -2000, y: 0, w: 1440, h: 900 }, f2 = { ...v, x: v.x - v.w - 80 }, s2 = duplicateSpot(f2, others, 80);
  assert.deepEqual([f2.x + s2.dx, f2.y + s2.dy], [-2000, 0]);
});
