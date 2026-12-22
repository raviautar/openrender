// Sending a comment in a doc: the typing goes back to the doc at once, after the comment's words, and a server that
// answers late never moves the caret of someone who has typed on somewhere else meanwhile (viewer/doc-side.js post,
// resolveThread). Words typed after Send used to land in the commented line when the post arrived.

import { test } from "node:test";
import assert from "node:assert/strict";
import { openDoc, fire, tick, document } from "./doc-dom.mjs";

const box = (d) => d.margin.querySelector(".mcard.draft textarea");
const words = (ta, text) => { ta.value = text; fire(ta, "input", { bubbles: false }); };
const send = (d) => fire(box(d), "keydown", { key: "Enter", bubbles: false });
// The server's answer, when the test says.
// A click in the doc: the focus and the caret go there.
const clickAt = (d, i, n) => { d.E.root.focus(); d.caret(i, n); };
// Typing where the caret is now.
const typeHere = (d, text) => { const s = d.E.getSel(); assert.ok(s, "a caret in the doc"); d.E.insertTextAt(s, text); d.side.refresh(); };
const slow = (d, key = "create") => { const was = d.threads[key]; let go; d.threads[key] = (...a) => new Promise((r) => { go = () => r(was(...a)); }); return () => go(); };

test("after Send the caret is in the doc right away, after the comment's words", async () => {
  const d = openDoc("First line here\n\n- Beans along the fence\n");
  const answer = slow(d);
  d.select(1, 0, 1, 21); d.side.startComment(); await tick();
  words(box(d), "Which beans?"); send(d);
  assert.ok(d.E.root.contains(document.activeElement) || document.activeElement === d.E.root, "the focus is back in the doc before the server answers");
  typeHere(d, "!");
  assert.equal(d.words(1), "Beans along the fence!");
  answer(); await tick(20);
  assert.equal(d.posted.length, 1);
});

test("typing on elsewhere while the comment posts: the late answer leaves the caret where the person is", async () => {
  const d = openDoc("First line here\n\n- Beans along the fence\n");
  const answer = slow(d);
  d.select(1, 0, 1, 21); d.side.startComment(); await tick();
  words(box(d), "Which beans?"); send(d);
  clickAt(d, 0, 5); typeHere(d, " one");
  answer(); await tick(20);
  typeHere(d, " two");
  assert.equal(d.words(0), "First one two line here");
  assert.equal(d.words(1), "Beans along the fence", "nothing typed lands in the commented line");
});

test("a comment that doesn't post stays as a draft card and doesn't take the typing away from the doc", async () => {
  const d = openDoc("First line here\n\n- Beans along the fence\n");
  d.threads.create = async () => { throw new Error("The disk is full"); };
  d.select(1, 0, 1, 21); d.side.startComment(); await tick();
  words(box(d), "Which beans?"); send(d);
  clickAt(d, 0, 5);
  await tick(20);
  assert.ok(!d.margin.contains(document.activeElement), "the focus isn't pulled into the comment box");
  assert.equal(d.S.draft?.text, "Which beans?", "its words are kept");
  typeHere(d, " one");
  assert.equal(d.words(0), "First one line here");
});

test("resolving: a late answer doesn't move the caret of someone typing on", async () => {
  const md = "First line here\n\n- Beans along the fence\n";
  const d = openDoc(md, { comments: [] });
  d.select(1, 0, 1, 21); d.side.startComment(); await tick();
  words(box(d), "Which beans?"); send(d); await tick(20);
  const answer = slow(d, "resolve");
  const card = d.margin.querySelector(".mcard.on") || d.margin.querySelector(".mcard");
  fire(card.querySelector(".mc-resolve, [aria-label='Resolve']"), "click");
  clickAt(d, 0, 5); typeHere(d, " one");
  answer(); await tick(20);
  typeHere(d, " two");
  assert.equal(d.words(0), "First one two line here");
});
