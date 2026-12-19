// Comments in a doc while it is written in (viewer/doc-side.js, doc-edits.js carrySpot, lib/comments.mjs): a comment and
// a comment being written stay on their words through Return, joined lines and edits; boxes and lists close with what
// they belong to.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDoc, fire, tick } from "./doc-dom.mjs";
import { anchorSpan, locateSpan, spotOf, carrySpot } from "../viewer/doc-edits.js";
import { parseDoc, plainOf } from "../viewer/doc-md.js";
import { wordsAtPress } from "../viewer/doc-side.js";

// A comment of mine on the words from (bi, start) to (bi2, end).
const on = (md, bi, start, bi2, end, id = "c1") => ({
  id, resolved: false, anchor: { tab: "t1", ...anchorSpan(parseDoc(md), bi, start, bi2, end) },
  messages: [{ id: "m1", author: { name: "Me", kind: "person" }, text: "Why?", at: new Date().toISOString() }],
});
// The words a comment's highlight is on, line by line.
const marked = (d, id) => d.root.querySelectorAll(`.dm.cm[data-thread="${id}"]`).map((x) => x.textContent);
const enter = (d, i, n) => { d.caret(i, n); d.input("insertParagraph"); };
const write = (d, i, n, text) => { const b = d.E.blocks[i]; d.E.insertTextAt({ a: { bid: b.id, off: n }, f: { bid: b.id, off: n } }, text); d.side.refresh(); };

test("Return inside commented words keeps the comment on all of them", async () => {
  const md = "First line here\n\nOne two three four\n";
  const one = openDoc(md, { comments: [on(md, 1, 4, 1, 13)] });
  enter(one, 1, 8);
  assert.deepEqual(marked(one, "c1"), ["two ", "three"]);
  // Over two lines, Return in the second one: its rest used to fall off the comment for good.
  const two = openDoc(md, { comments: [on(md, 0, 6, 1, 13)] });
  enter(two, 1, 8);
  assert.deepEqual(marked(two, "c1"), ["line here", "One two ", "three"]);
  enter(two, 0, 11);
  assert.deepEqual(marked(two, "c1"), ["line ", "here", "One two ", "three"]);
  await tick(1300);
  const quote = two.sent.at(-1)[1].quote;
  assert.equal(quote.replace(/\s+/g, " "), "line here One two three", "and that is what is saved");
  assert.ok(locateSpan(parseDoc(two.md()), two.sent.at(-1)[1]), "so a reload finds it");
});

test("Return over selected words inside a comment drops only those words from it", () => {
  const md = "One two three four\n";
  const d = openDoc(md, { comments: [on(md, 0, 0, 0, 18)] });
  d.select(0, 4, 0, 8); d.input("insertParagraph");
  assert.deepEqual([d.words(0), d.words(1)], ["One ", "three four"]);
  assert.deepEqual(marked(d, "c1"), ["One ", "three four"]);
});

test("a commented line joined to the line above keeps its comment, and Undo after a Return does too", () => {
  const md = "Do step two\n\nDo step two\n";
  const d = openDoc(md, { comments: [on(md, 1, 3, 1, 11)] });
  d.caret(1, 0); d.back();
  assert.equal(d.words(0), "Do step twoDo step two");
  const mark = d.root.querySelector('.dm.cm[data-thread="c1"]');
  assert.equal(mark.previousSibling?.textContent, "Do step twoDo ", "on its own words, not the same words before them");
  const e = openDoc(md, { comments: [on(md, 0, 3, 1, 11)] });
  enter(e, 1, 5); e.E.undo();
  assert.deepEqual(marked(e, "c1"), ["step two", "Do step two"]);
});

test("carrySpot: most of the words gone lets the comment go; a word fixed in them doesn't", () => {
  const at = (md) => parseDoc(md).map((b, i) => ({ ...b, id: "b" + i }));
  const a = at("One two three\n"), spot = spotOf(a, { bi: 0, start: 4, bi2: 0, end: 13 });
  assert.deepEqual(carrySpot(spot, at("One too three\n")), { bi: 0, start: 4, bi2: 0, end: 13, moved: true });
  assert.deepEqual(carrySpot(spot, at("Now One two three\n")), { bi: 0, start: 8, bi2: 0, end: 17, moved: true });
  assert.equal(carrySpot(spot, at("One\n")), null);
  assert.equal(carrySpot(spot, at("Something else\n")), null);
});

// ---------- a comment being written

const start = (d, bi, n, m) => { d.select(bi, n, bi, m); d.side.startComment(); };
const box = (d) => d.margin.querySelector(".mcard.draft textarea");
const words = (ta, text) => { ta.value = text; fire(ta, "input", { bubbles: false }); };
const post = async (d) => { fire(box(d), "keydown", { key: "Enter", bubbles: false }); await tick(); };

test("a comment being written on a phrase that's there twice stays on its own one, whatever is added above, and posts", async () => {
  const d = openDoc("- step two\n- step two\n- step two\n");
  start(d, 1, 0, 8); words(box(d), "Which one?");
  const P = (t) => ({ type: "p", inl: [{ text: t }], indent: 0, attrs: {} });
  for (const t of ["a", "b", "c", "step two"]) { d.E.caret(d.E.blocks[0].id, 0); d.E.insertBlocks([P(t)]); }
  assert.equal(d.S.draft.lost, "", "its words are still there");
  await post(d);
  assert.equal(d.posted.length, 1);
  const at = locateSpan(d.E.blocks, d.posted[0].anchor);
  assert.equal(at.bi, d.E.blocks.findIndex((b) => b.type === "bullet") + 1, "on the second item, as picked");
});

test("a comment being written follows a word fixed in its words, and posts on them as they are now", async () => {
  const d = openDoc("The quik brown fox jumps\n");
  start(d, 0, 4, 18); words(box(d), "Nice");
  write(d, 0, 7, "c");
  assert.equal(d.S.draft.lost, "");
  await post(d);
  assert.equal(d.posted[0].anchor.quote, "quick brown fox");
});

test("a comment whose words went doesn't hop to the same words in the next line, and doesn't post", async () => {
  const d = openDoc("- step two\n- step two\n");
  start(d, 0, 0, 8); words(box(d), "This");
  d.E.deleteSelection({ a: { bid: d.E.blocks[0].id, off: 0 }, f: { bid: d.E.blocks[0].id, off: 8 } }); d.side.refresh();
  assert.equal(d.S.draft.lost, "Its words have changed");
  await post(d);
  assert.equal(d.posted.length, 0);
  assert.equal(d.S.draft.text, "This", "what was typed is still there");
});

test("a posted comment whose line is deleted says its words are gone; it doesn't take to the same words elsewhere, and Undo brings it back", () => {
  const three = "- step two\n- step two\n- step two\n";
  for (const [md, i, n, m] of [
    [three, 1, 0, 8], [three, 0, 0, 8], [three, 2, 0, 8],
    ["We ship the app soon.\n\nMore.\n\nWe ship the app soon.\n", 0, 0, 21],
    ["Pay the rent now.\n\nPay the rent later.\n", 0, 0, 12],
    ["Then call the customer.\n\nA\n\nB\n\nC\n\nFirst call the customer back.\n", 0, 5, 22],
  ]) {
    const d = openDoc(md, { comments: [on(md, i, n, i, m)] }), why = `${md} ${i}`;
    assert.equal(marked(d, "c1").length, 1, why);
    const id = d.E.blocks[i].id;
    d.E.removeBlock(id); d.side.refresh(); d.side.refresh();
    assert.deepEqual(marked(d, "c1"), [], why);
    d.E.undo(); d.side.refresh();
    assert.deepEqual(marked(d, "c1").length, 1, why);
    assert.equal(d.root.querySelector("[data-thread=c1]").closest(".blk").dataset.bid, id, why);
  }
  // Only the words go, and the line has them once more.
  const md = "step two, then step two\n", d = openDoc(md, { comments: [on(md, 0, 0, 0, 8)] });
  d.E.deleteSelection({ a: { bid: d.E.blocks[0].id, off: 0 }, f: { bid: d.E.blocks[0].id, off: 8 } }); d.side.refresh();
  assert.deepEqual(marked(d, "c1"), []);
});

test("a comment goes along with words cut and pasted in another line, and stays when its line is changed on both sides of it", () => {
  const md = "The big deal now.\n\nOther words.\n", d = openDoc(md, { comments: [on(md, 0, 4, 0, 12)] });
  const line = (i, text) => { d.E.updateBlock(d.E.blocks[i].id, (b) => { b.inl = [{ text }]; }); d.side.refresh(); };
  line(0, "A big deal then!");
  assert.deepEqual(marked(d, "c1"), ["big deal"]);
  line(0, "A then!");
  assert.deepEqual(marked(d, "c1"), []);
  line(1, "Other big deal words.");
  assert.deepEqual(marked(d, "c1"), [], "the same words typed elsewhere aren't them");
  line(1, "Other A big deal then! words.");
  assert.deepEqual(marked(d, "c1"), ["big deal"]);
});

test("looked for after a reload, a comment's words in another line count only with the words around them", () => {
  const find = (md, i, n, m, now) => locateSpan(parseDoc(now), anchorSpan(parseDoc(md), i, n, i, m))?.bi ?? null;
  assert.equal(find("Pay the rent now.\n\nPay the rent later.\n", 0, 0, 12, "More.\n\nPay the rent later.\n"), null);
  assert.equal(find("Then call the customer.\n\nFirst call the customer back.\n", 0, 5, 22, "A\n\nFirst call the customer back.\n"), null);
  assert.equal(find("We pay the rent now.\n", 0, 3, 15, "A\n\nB\n\nC\n\nD\n\nWe pay the rent now.\n"), 4, "lines put in above it");
  assert.equal(find("Every month on the first we pay the rent now.\n", 0, 28, 40, "A\n\nEvery month on the first we pay the rent, always.\n"), 1, "and the words after it changed");
  assert.equal(find("We pay the rent now.\n", 0, 3, 15, "They pay the rent, always.\n"), 0, "in its own place whatever is around it");
});

test("after a reload the draft is found where its words were when the page closed", () => {
  const d = openDoc("- step two\n- step two\n- step two\n");
  start(d, 2, 0, 8); words(box(d), "Kept");
  write(d, 2, 4, "by-");
  const e = openDoc(d.md(), { reload: true });
  assert.equal(e.S.draft.text, "Kept");
  assert.deepEqual(marked(e, "draft"), ["stepby- two"]);
});

// ---------- boxes and lists

const away = () => { const x = document.body; for (const fn of document._listeners.get("pointerdown") || []) fn({ type: "pointerdown", target: x }); };

test("an edit box closes with its thread, keeps its words, and opens on them again", () => {
  const md = "One two three\n";
  const d = openDoc(md, { comments: [on(md, 0, 0, 0, 3)] });
  const editing = () => d.margin.querySelector("textarea.mc-edit");
  const edit = () => { fire(d.margin.querySelector(".mcard.thread .mc-more"), "click"); document.querySelectorAll(".menu button").find((b) => /Edit/.test(b.textContent)).click(); };
  d.side.activate("thread", "c1"); edit();
  assert.ok(editing());
  away();
  assert.ok(!editing(), "an unchanged one just closes");
  d.side.activate("thread", "c1");
  assert.ok(!editing());
  edit(); words(editing(), "Why this?");
  d.said(); away();
  assert.ok(!editing());
  assert.match(d.said().join(), /Edit kept/);
  d.side.activate("thread", "c1");
  assert.equal(editing().value, "Why this?");
  fire(editing(), "keydown", { key: "Escape", bubbles: false });
  away(); d.side.activate("thread", "c1");
  assert.ok(!editing(), "cancelled is gone");
});

test("an open @ list goes over to the box that takes its box's place, and goes with a box that goes", async () => {
  const md = "One two three\n";
  const c = on(md, 0, 0, 0, 3), d = openDoc(md, { comments: [c] });
  d.side.activate("thread", "c1");
  const ta = () => d.margin.querySelector(".mc-reply textarea"), lists = () => document.querySelectorAll(".mention-list");
  ta().focus(); words(ta(), "@");
  assert.equal(lists().length, 1);
  // A reply from somebody else draws the card again.
  const old = ta();
  c.messages.push({ id: "m2", author: { name: "Agent", kind: "agent" }, text: "Because", at: new Date().toISOString() });
  d.side.refresh(); await tick(5);
  assert.notEqual(ta(), old);
  assert.equal(lists().length, 1, "one list, the new box's");
  fire(lists()[0].querySelector("button"), "click");
  assert.match(ta().value, /^@\S+ $/, "a pick goes in the box on screen");
  words(ta(), "@"); assert.equal(lists().length, 1);
  c.resolved = true; d.side.refresh(); await tick(5);
  assert.equal(lists().length, 0);
});

test("on a phone, writing in commented words puts their card away", () => {
  const md = "One two three\n";
  const d = openDoc(md, { comments: [on(md, 0, 0, 0, 3)] }), wide = innerWidth;
  const card = () => d.margin.querySelector(".mcard.on");
  d.side.activate("thread", "c1");
  fire(d.E.root, "beforeinput", { inputType: "insertText", data: "a" });
  assert.ok(card(), "beside the words on a wide window it stays");
  try {
    globalThis.innerWidth = 402;
    fire(d.E.root, "beforeinput", { inputType: "insertText", data: "b" });
    assert.ok(!card());
  } finally { globalThis.innerWidth = wide; }
});

test("a press on Comment that is dragged off leaves no words behind", () => {
  const btn = document.createElement("button"), other = document.createElement("div");
  document.body.append(btn); document.body.append(other);
  const up = (target) => { for (const fn of document._listeners.get("pointerup") || []) fn({ type: "pointerup", target, clientX: 0, clientY: 0 }); };
  const take = wordsAtPress(btn, () => "words");
  fire(btn, "pointerdown"); up(btn);
  assert.equal(take(), "words", "the click of that press");
  assert.equal(take(), null, "once");
  fire(btn, "pointerdown"); up(other);
  assert.equal(take(), null);
});

// ---------- the server keeps all the words

test("a comment on a long paragraph keeps all its words", async () => {
  const { openComments } = await import("../lib/comments.mjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-anchor-"));
  fs.mkdirSync(path.join(dir, "x"), { recursive: true });
  const store = { get: () => ({ id: "x", type: "doc", title: "X" }), artifactsDir: dir, noteWrite() {} };
  const long = "word ".repeat(700).trim(), blocks = parseDoc(long + "\n");
  let t;
  try { t = openComments({ store, dataDir: dir }).create("x", { text: "Too long", anchor: { tab: "t1", ...anchorSpan(blocks, 0, 0, 0, plainOf(blocks[0]).length) } }); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  assert.equal(t.anchor.quote.length, long.length);
  assert.equal(locateSpan(blocks, t.anchor).end, long.length);
});

test("on a phone, what sits at the bottom of a doc sits above the keyboard", () => {
  const css = fs.readFileSync(new URL("../viewer/doc.css", import.meta.url), "utf8");
  for (const sel of [".mcard.draft.kept", ".doc-dock"]) {
    const rules = css.split("}").filter((r) => r.split("{")[0].trim().endsWith(sel) && /[\s;{]bottom: (?!auto)/.test(r));
    assert.ok(rules.length, `${sel} has a place at the bottom`);
    for (const r of rules) assert.match(r, /bottom: calc\([^;]*var\(--kb, 0px\)\)/, sel);
  }
  // Messages are lifted once, by the margin every view has: a view's own place adds no keyboard to it.
  const dir = new URL("../viewer/", import.meta.url), toasts = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".css"))) for (const r of fs.readFileSync(new URL(f, dir), "utf8").split("}")) {
    const [sel, body = ""] = r.split("{").slice(-2);
    if (/\.toasts\s*$/.test(sel)) toasts.push([f, sel.trim(), body]);
  }
  assert.deepEqual(toasts.filter(([, , b]) => b.includes("--kb")).map(([f]) => f), ["theme.css"]);
  assert.match(toasts.find(([f]) => f === "theme.css")[2], /margin-bottom: var\(--kb, 0px\)/);
  for (const sel of ["body.is-doc .toasts", "body.doc-draft-kept .toasts"]) assert.ok(toasts.some(([f, s, b]) => f === "doc.css" && s.endsWith(sel) && /bottom: \d+px/.test(b)), `${sel} stands above the tool bar`);
});

test("a link to a resolved comment opens the Resolved list on it, with its words selected", () => {
  const md = "One two three four\n";
  const d = openDoc(md, { comments: [{ ...on(md, 0, 4, 0, 13), resolved: true }, on(md, 0, 0, 0, 3, "c2")] });
  d.side.activate("thread", "c1", true);
  const panel = document.querySelector(".doc-panel");
  assert.equal(panel?.querySelector('[data-f="resolved"]').getAttribute("aria-selected"), "true");
  assert.deepEqual(panel.querySelectorAll(".dp-item").map((x) => x.dataset.tid), ["c1"]);
  assert.equal(String(getSelection().getRangeAt(0).toString?.() ?? ""), "two three");
  // Its words gone, it is listed all the same.
  const gone = openDoc("Other words\n", { comments: [{ ...on(md, 0, 4, 0, 13), resolved: true }] });
  gone.side.activate("thread", "c1", true);
  assert.equal(document.querySelector('.doc-panel .dp-item').dataset.tid, "c1");
  // An open one goes to its words as before.
  d.side.activate("thread", "c2", true);
});
