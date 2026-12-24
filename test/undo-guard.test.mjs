// An undo or redo of an edit inside an artboard checks it finds what it left there (viewer/board-source.js): when
// an agent or another tab changed the file meanwhile, it is refused instead of writing over or removing a
// neighbour that moved into the same place.

import { test } from "node:test";
import assert from "node:assert/strict";
import * as B from "../viewer/board-source.js";

const page = (inner) => `<!doctype html><html><head><meta charset="utf-8"></head><body>\n<div>\n${inner}</div>\n</body></html>\n`;
const S0 = page(`  <p>First</p>\n  <p>Second</p>\n`);
// An agent puts a paragraph first: what was at [0, 1] is now at [0, 2].
const agent = (s) => B.applyEdits(s, [{ op: "insert", parent: [0], index: 0, html: "<p>Agent</p>" }]).text;

test("undo and redo of a change, a new element, a removal and a move give the file back byte for byte", () => {
  for (const edits of [
    [{ path: [0, 1], tag: "p", text: "Changed" }],
    [{ path: [0, 1], tag: "p", style: { color: "red" } }],
    [{ op: "insert", parent: [0], index: 1, html: "<div>New</div>" }],
    [{ op: "remove", path: [0, 0] }],
    [{ op: "move", path: [0, 0], index: 1 }],
    [{ op: "replace", path: [0, 1], html: "<h2>Other</h2>" }],
  ]) {
    const out = B.applyEdits(S0, edits);
    const back = B.applyEdits(out.text, out.inverse);
    assert.equal(back.text, S0, JSON.stringify(edits));
    const again = B.applyEdits(back.text, out.checked);
    assert.equal(again.text, out.text, "redo: " + JSON.stringify(edits));
  }
});

test("undo of words typed into an element refuses once another element of the same kind took its place", () => {
  const out = B.applyEdits(S0, [{ path: [0, 1], tag: "p", text: "Changed" }]);
  const changed = agent(out.text);
  assert.throws(() => B.applyEdits(changed, out.inverse), /isn't there any more/);
  assert.match(changed, /<p>Second<\/p>|<p>Changed<\/p>/);
});

test("undo of an element added refuses rather than removing the one the agent put in its place", () => {
  const out = B.applyEdits(S0, [{ op: "insert", parent: [0], index: 0, html: "<p>Mine</p>" }]);
  const changed = agent(out.text);
  assert.throws(() => B.applyEdits(changed, out.inverse), /isn't there any more/);
});

test("redo of a removal refuses rather than removing a different element", () => {
  const out = B.applyEdits(S0, [{ op: "remove", path: [0, 1] }]);
  const back = B.applyEdits(out.text, out.inverse).text;
  assert.throws(() => B.applyEdits(agent(back), out.checked), /isn't there any more/);
});

test("undo of a move refuses once something else sits where the moved element went", () => {
  const out = B.applyEdits(S0, [{ op: "move", path: [0, 0], index: 1 }]);
  assert.throws(() => B.applyEdits(agent(out.text), out.inverse), /isn't there any more/);
});

test("an agent's change elsewhere in the file doesn't stop the undo", () => {
  const out = B.applyEdits(S0, [{ path: [0, 1], tag: "p", text: "Changed" }]);
  const elsewhere = B.applyEdits(out.text, [{ op: "insert", parent: [0], html: "<p>Agent at the end</p>" }]).text;
  const back = B.applyEdits(elsewhere, out.inverse).text;
  assert.match(back, /<p>Second<\/p>/);
  assert.match(back, /Agent at the end/);
});

test("words typed while an agent put an element before theirs find the element by its words, and only when it's the one", () => {
  const changed = agent(S0);
  assert.deepEqual(B.findByWords(changed, "p", "Second"), [0, 2]);
  assert.equal(B.findByWords(page(`  <p>Same</p>\n  <p>Same</p>\n`), "p", "Same"), null);
  assert.equal(B.findByWords(changed, "p", "Gone"), null);
});

test("words typed in a button an agent made a link meanwhile go on that link: of any kind, the innermost with those words", () => {
  const before = page(`  <p>Tool library</p>\n  <button>Donate a tool</button>\n`);
  const after = page(`  <p>Tool library</p>\n  <a href="See.dc.html">See all</a>\n  <div><a href="Donate.dc.html">Donate a tool</a></div>\n`);
  assert.equal(B.findByWords(after, "button", "Donate a tool"), null);
  assert.deepEqual(B.findByWords(after, null, "Donate a tool"), [0, 2, 0]);
  const was = { text: B.inverseChange(before, { path: [0, 1], tag: "button", text: "" }).text };
  const out = B.applyEdits(after, [{ path: [0, 2, 0], tag: "a", text: "Give a tool", was }]).text;
  assert.match(out, /<a href="Donate.dc.html">Give a tool<\/a>/);
  assert.match(out, /See all/);
  assert.equal(B.findByWords(page(`  <a>Same</a>\n  <b>Same</b>\n`), null, "Same"), null);
});

test("two steps on the same element undo in order with nothing changed outside (style spacing, line breaks, entities)", () => {
  const S = page(`  <p style="color:red;font-size:12px">First</p>\n  <p>\n    Second\n  </p>\n`);
  for (const steps of [
    [[{ op: "move", path: [0, 0], index: 1 }], [{ path: [0, 1], tag: "p", style: { color: "blue" } }]],
    [[{ op: "move", path: [0, 1], index: 0 }], [{ path: [0, 0], tag: "p", text: "X" }]],
    [[{ op: "insert", parent: [0], index: 0, html: "<p>\n    Copy\n  </p>" }], [{ path: [0, 0], tag: "p", text: "X" }]],
    [[{ op: "insert", parent: [0], index: 0, html: "<p>a<br/>b &amp; c</p>" }], [{ path: [0, 0], tag: "p", text: "X" }]],
    [[{ path: [0, 0], tag: "p", css: "color:green" }], [{ path: [0, 0], tag: "p", style: { top: "4px" } }], [{ op: "move", path: [0, 0], index: 1 }]],
  ]) {
    let s = S; const done = [];
    for (const e of steps) { const r = B.applyEdits(s, e); done.push(r); s = r.text; }
    for (let i = done.length - 1; i >= 0; i--) s = B.applyEdits(s, done[i].inverse).text;
    for (const r of done) s = B.applyEdits(s, r.checked).text;
    assert.equal(s, done.at(-1).text, JSON.stringify(steps));
  }
});

test("look-alike elements are told apart by what is in them (a picture in a figure)", () => {
  const fig = (n) => `  <figure><img src="${n}.jpg"></figure>\n`;
  const S = page(fig("a") + fig("b") + fig("c"));
  const out = B.applyEdits(S, [{ op: "move", path: [0, 2], index: 0 }]);
  const changed = B.applyEdits(out.text, [{ op: "insert", parent: [0], index: 0, html: '<figure><img src="new.jpg"></figure>' }]).text;
  assert.throws(() => B.applyEdits(changed, out.inverse), /isn't there any more/);
});
