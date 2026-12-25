// The colours a render shows, as words search finds it by (lib/colour-words.mjs, lib/search.mjs). Made-up content.
import { test } from "node:test";
import assert from "node:assert/strict";
import { colourWords, familyOf } from "../lib/colour-words.mjs";
import { passagesOf, searchPassages } from "../lib/search.mjs";

const filesOf = (o) => ({ list: () => Object.keys(o), read: (r, max = Infinity) => (typeof o[r] === "string" && o[r].length <= max ? o[r] : null) });

test("a colour's family: the words people say, no greys", () => {
  assert.equal(familyOf("#7d3c98"), "purple");
  assert.equal(familyOf("#1f8a8a"), "teal");
  assert.equal(familyOf("#d9a520"), "yellow");
  assert.equal(familyOf("#ef6f5e"), "coral");
  assert.equal(familyOf("#2e6b3a"), "green");
  assert.equal(familyOf("#1d3557"), "blue");
  assert.equal(familyOf("#e07a9b"), "pink");
  assert.equal(familyOf("#f08a24"), "orange");
  assert.equal(familyOf("rgb(125, 60, 152)"), "purple");
  assert.equal(familyOf("#fff"), null);
  assert.equal(familyOf("#333333"), null);
  assert.equal(familyOf("#f5f6f8"), null);
  assert.equal(familyOf("yellow"), "yellow", "a sticky's fill by its name");
  assert.equal(familyOf("nonsense"), null);
});

test("a render's colours from its own files, the most used first; a deck's theme and its comments aren't its colours", () => {
  const w = colourWords(filesOf({
    "project/Home.dc.html": `<style>h1{color:#7d3c98} .b{background:#7d3c98;border:1px solid #1f8a8a} p{color:#333}</style>`,
    "project/theme.css": ":root{--accent:#3d6df2;--a2:#3d6df2;--a3:#3d6df2}",
    "comments.json": '{"text":"make it #ff0000"}',
    "notes.md": "#ff0000 in words",
  }));
  assert.match(w, /^Purple, violet, plum/);
  assert.match(w, /Teal/);
  assert.doesNotMatch(w, /Blue|Red/);
  assert.equal(colourWords(filesOf({ "a.html": "<p style='color:#222;background:#fafafa'>x</p>" })), "", "only greys: none");
});

test("search: 'plum' and 'bike plum' find the design whose page is plum; the colours are one passage, said as Colours", () => {
  const a = { id: "d1", type: "design", title: "Bike repair shop pitch" };
  const files = filesOf({
    "canvas.json": JSON.stringify({ pages: [{ id: "p1", name: "Page 1" }], boards: { "Home.dc.html": { page: "p1", title: "Home" } } }),
    "Home.dc.html": `<!doctype html><html><head><style>body{margin:0;background:#7d3c98;color:#fff}</style></head><body><h1>Open on Saturdays</h1></body></html>`,
  });
  const ps = passagesOf(a, files);
  const colours = ps.filter((p) => p.where === "Colours");
  assert.equal(colours.length, 1);
  for (const q of ["plum", "bike plum", "purple"]) {
    const r = searchPassages(a, ps, q);
    assert.ok(r, q);
  }
  const hit = searchPassages(a, ps, "plum").hits.find((h) => h.where === "Colours");
  assert.ok(hit && hit.marks.length, "the word is marked in what the card shows");
  assert.equal(searchPassages(a, ps, "teal"), null, "another colour doesn't find it");
  assert.equal(searchPassages(a, ps, "white"), null, "white isn't a colour one is found by");
  // a doc's words are its own; no colours passage for it
  const doc = passagesOf({ id: "x", type: "doc", title: "Notes" }, filesOf({ "doc.json": JSON.stringify({ tabs: [{ id: "t1", name: "Tab 1" }] }), "tabs/t1.md": "plain words <span style='color:#7d3c98'>x</span>" }));
  assert.ok(!doc.some((p) => p.where === "Colours"));
});
