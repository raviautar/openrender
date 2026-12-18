// What changed in a design's version, in a few words (lib/versions.mjs designChanges): cycle 1 of the Phoenix run,
// "versions only show a time and an author, nothing about what changed".

import { test } from "node:test";
import assert from "node:assert/strict";
import { designChanges } from "../lib/versions.mjs";

const base = () => ({
  pages: [{ id: "p1", name: "Home" }, { id: "p2", name: "Gallery" }],
  boards: { "a.dc.html": { x: 0, y: 0, w: 390, h: 844, page: "p1", title: "A" }, "b.dc.html": { x: 500, y: 0, w: 390, h: 844, page: "p1", title: "B" } },
  notes: { n1: { text: "Hi", x: 0, y: -100, page: "p1" } },
});

test("the first version, and nothing named", () => {
  assert.equal(designChanges(null, base()), "First version");
  assert.equal(designChanges(base(), base()), "");
});

test("boards moved, edited inside, a note added, all on one page", () => {
  const b = base();
  b.boards["a.dc.html"].x = 40;
  b.boards["b.dc.html"].y = 20;
  b.notes.n2 = { text: "New", x: 0, y: 0, page: "p1" };
  const s = designChanges(base(), b, { "project/a.dc.html": "h1" }, { "project/a.dc.html": "h2" });
  assert.equal(s, "1 board edited · 2 boards moved · 1 note added, on Home");
});

test("pages added, renamed, a board moved to another page; long lists say how many more", () => {
  const b = base();
  b.pages.push({ id: "p3", name: "Power test" });
  b.pages[1].name = "Shots";
  b.boards["a.dc.html"].page = "p2";
  b.boards["c.dc.html"] = { x: 0, y: 0, w: 10, h: 10, page: "p3" };
  delete b.notes.n1;
  const s = designChanges(base(), b);
  assert.match(s, /^page "Power test" added · page "Gallery" renamed "Shots" · 1 board added and 2 more$/);
});
