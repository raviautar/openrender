// What changed in a design's version, in a few words (lib/versions.mjs designChanges): cycle 1 of the Phoenix run,
// "versions only show a time and an author, nothing about what changed".

import { test } from "node:test";
import assert from "node:assert/strict";
import { designChanges } from "../lib/versions.mjs";
import { docChanges } from "../lib/docs.mjs";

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
  assert.equal(s, "1 artboard edited · 2 artboards moved · 1 note added, on Home");
});

test("pages added, renamed, a board moved to another page; long lists say how many more", () => {
  const b = base();
  b.pages.push({ id: "p3", name: "Power test" });
  b.pages[1].name = "Shots";
  b.boards["a.dc.html"].page = "p2";
  b.boards["c.dc.html"] = { x: 0, y: 0, w: 10, h: 10, page: "p3" };
  delete b.notes.n1;
  const s = designChanges(base(), b);
  assert.match(s, /^page “Power test” added · page “Gallery” renamed “Shots” · 1 artboard added and 2 more$/);
});

test("a doc's version: lines changed, added and removed, tabs, and which tab", () => {
  const v = (md, tabs = { t1: "Plan" }) => ({ tabs: Object.entries(tabs).map(([id, title]) => ({ id, title })), md: typeof md === "string" ? { t1: md } : md });
  const two = { t1: "Plan", t2: "Notes" }, A = "# Head\n\nOne.\n\nTwo.\n\n- a\n- b\n";
  assert.equal(docChanges(null, v(A)), "First version");
  assert.equal(docChanges(v(A), v(A)), "");
  assert.equal(docChanges(v(A), v(A.replace("One.", "One more."))), "1 line changed");
  assert.equal(docChanges(v(A), v(A.replace("One.", "One more.").replace("- a\n", "") + "- c\n- d\n")), "1 line changed · 2 lines added · 1 line removed");
  assert.equal(docChanges(v({ t1: A, t2: "x\n" }, two), v({ t1: A, t2: "x\n\ny\n" }, two)), "1 line added, in Notes");
  assert.equal(docChanges(v(A), v({ t1: A, t2: "" }, two)), "tab “Notes” added");
  assert.equal(docChanges(v({ t1: A, t2: "" }, two), v(A, { t1: "The plan" })), "tab “Plan” renamed “The plan” · tab “Notes” removed");
});

test("a doc version's line in the list counts as its compare bar does: a line that came back with a word more is one changed", async () => {
  const { pairBlocks, counted, saidOf } = await import("../viewer/doc-compare.js");
  const { parseDoc, readText, TEXT_TYPES } = await import("../viewer/doc-md.js");
  const { diffBlocks } = await import("../viewer/doc-edits.js");
  const a = "Intro words here.\n\nOne two three four.\n\nFive six seven eight.\n", b = "Intro words here.\n\nBrand new line.\n\nOne two three four nine.\n";
  const v = (md) => ({ tabs: [{ id: "t1", title: "T" }], md: { t1: md } });
  assert.equal(docChanges(v(a), v(b)), "1 line changed · 1 line added · 1 line removed");
  const bar = saidOf(counted(pairBlocks(diffBlocks(parseDoc(a), parseDoc(b)), (x) => (TEXT_TYPES.includes(x.type) ? readText(x.inl) : null))));
  assert.equal(bar, "1 changed, 1 added, 1 removed");
});
