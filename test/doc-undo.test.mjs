// Two writers in one doc: merging their texts (viewer/doc-merge.js), and an Undo that takes back only this person's
// own change (viewer/doc-history.js), in the real editor and the real page on the fake DOM.

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDoc, serializeDoc, plainOf, blockKey, hashText } from "../viewer/doc-md.js";
import { merge3, mergeText, revert, cloneBlock } from "../viewer/doc-merge.js";

let ids = 0;
const nid = () => "i" + ids++;
const withIds = (list) => list.map((b) => (b.id ? b : { ...b, id: nid() }));
const doc = (md) => withIds(parseDoc(md));
const words = (list) => list.map(plainOf);
const keys = (list) => list.map(blockKey).join("\n");
const again = (list) => parseDoc(serializeDoc(list.map((b) => ({ ...b, raw: null }))));
// One block's words changed, the rest the same objects' copies.
const change = (list, i, fn) => list.map((b, k) => { const c = cloneBlock(b); if (k === i) { fn(c); c.raw = null; } return c; });
const say = (text) => (b) => { b.inl = [{ text }]; };
// What the page holds after theirs (Markdown) came in over `after`.
const come = (after, md) => withIds(merge3(again(after), after.map(cloneBlock), parseDoc(md)).blocks);

// ---------- merge3

// A seeded doc, and edits on it whose words are all different, so every one can be looked for after.
function writer(seed) {
  let s = seed * 7919, n = 0;
  const rnd = (k) => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return Math.floor((s / 0x80000000) * k); };
  const VOC = "alpha beta gamma delta the a of is to river stone cloud".split(" ");
  const text = () => Array.from({ length: 2 + rnd(7) }, () => VOC[rnd(VOC.length)]).join(" ");
  const block = (t) => {
    const k = rnd(12), line = (type) => ({ type, inl: [{ text: t }], indent: 0, attrs: {} });
    if (k < 6) return line("p");
    if (k < 9) return line(k < 8 ? "bullet" : "h2");
    if (k === 9) return { type: "code", text: t, lang: "", indent: 0 };
    if (k === 10) return { type: "table", rows: [[[{ text: t }], [{ text: "k" }]], [[{ text: "v" }], [{ text: VOC[rnd(12)] }]]], aligns: ["", ""], header: true, borders: "all", width: "", indent: 0 };
    return { type: "divider", indent: 0 };
  };
  function edit(list, tag) {
    const out = list.map(cloneBlock), word = () => tag + n++;
    for (let times = 1 + rnd(3); times--;) {
      const i = rnd(out.length || 1), b = out[i], op = rnd(9);
      const rewrite = (f) => {
        const go = (t) => { const p = t.split(" "); f(p); return p.filter(Boolean).join(" "); };
        if (b?.type === "code") b.text = go(b.text);
        else if (b?.inl) b.inl = [{ text: go(plainOf(b)) }];
        else if (b?.rows) { const r = rnd(2), c = rnd(2); b.rows[r][c] = [{ text: go(b.rows[r][c].map((x) => x.text).join("")) }].filter((x) => x.text); }
      };
      if (op < 3) rewrite((p) => p.splice(rnd(p.length + 1), 0, word()));
      else if (op === 3) rewrite((p) => p.splice(rnd(p.length), 1, word()));
      else if (op === 4) rewrite((p) => { if (p.length > 1) p.splice(rnd(p.length), 1); });
      else if (op === 5) out.splice(rnd(out.length + 1), 0, { ...block(word() + " " + word()), id: nid() });
      else if (op === 6 && out.length > 1) out.splice(i, 1);
      else if (op === 7 && out.length > 1) { const [x] = out.splice(i, 1); out.splice(rnd(out.length + 1), 0, x); }
      else if (op === 8 && b?.inl) {
        const t = plainOf(b).split(" "), k = 1 + rnd(t.length - 1);
        if (t.length > 1) { b.inl = [{ text: t.slice(0, k).join(" ") }]; out.splice(i + 1, 0, { ...cloneBlock(b), id: nid(), inl: [{ text: t.slice(k).join(" ") }] }); }
      }
    }
    return out;
  }
  return { start: () => again(Array.from({ length: 1 + rnd(6) }, () => block(text()))), edit };
}
const tagged = (list, tag) => new Set(words(list).join(" ").split(/[^\p{L}\p{N}]+/u).filter((w) => new RegExp(`^${tag}\\d`).test(w)));

test("merge3, 4,000 seeded pairs of edits: no word either side typed is lost, and one side's change alone is that side's text", () => {
  for (let seed = 1; seed <= 4000; seed++) {
    const w = writer(seed), base = w.start();
    const mine = w.edit(withIds(base), "m"), theirs = again(w.edit(base, "t")), at = `seed ${seed}`;
    const none = merge3(base, mine, base);
    assert.ok(none.blocks.length === mine.length && none.blocks.every((b, i) => b === mine[i]) && !none.conflicts.length, `${at}: nothing from them leaves mine, object for object`);
    const all = merge3(base, withIds(base), theirs.map(cloneBlock));
    assert.equal(keys(all.blocks), keys(theirs), `${at}: nothing from me is theirs`);
    assert.equal(keys(merge3(base, mine, again(mine)).blocks), keys(mine), `${at}: my own text coming back changes nothing`);
    const m = merge3(base, mine.map(cloneBlock), theirs.map(cloneBlock));
    const have = words(m.blocks).join(" ").split(/[^\p{L}\p{N}]+/u), count = (x) => have.filter((y) => y === x).length;
    for (const x of [...tagged(mine, "m"), ...tagged(theirs, "t")]) {
      assert.ok(count(x), `${at}: ${x} is lost: ${words(m.blocks).join(" | ")}`);
      if (!m.conflicts.length) assert.equal(count(x), 1, `${at}: ${x} is there twice: ${words(m.blocks).join(" | ")}`);
    }
    const got = m.blocks.map((b) => b.id).filter(Boolean);
    assert.equal(new Set(got).size, got.length, `${at}: an id is there twice`);
  }
});

test("merge3: a paragraph they rewrote keeps its id, so the caret in it stays; a moved one is moved, not doubled", () => {
  const mine = doc("One.\n\nTwo words here.\n\nThree.\n");
  const r = merge3(parseDoc("One.\n\nTwo words here.\n\nThree.\n"), mine, parseDoc("One.\n\nNew.\n\nTwo other words here.\n\nThree.\n"));
  assert.equal(r.blocks[2].id, mine[1].id);
  const base = "The first paragraph.\n\nThe second paragraph.\n\nThe third one.\n";
  const edited = change(doc(base), 0, say("The first paragraph, mine."));
  const moved = merge3(parseDoc(base), edited, parseDoc("The second paragraph.\n\nThe third one.\n\nThe first paragraph.\n"));
  assert.deepEqual(words(moved.blocks), ["The second paragraph.", "The third one.", "The first paragraph, mine."]);
});

test("merge3: a line I split and a word they changed in its second half", () => {
  const base = "The quick fox jumps over the lazy dog.\n";
  const mine = doc("The quick fox\n\njumps over the lazy dog.\n");
  const r = merge3(parseDoc(base), mine, parseDoc("The quick fox jumps over the tired dog.\n"));
  assert.deepEqual(words(r.blocks), ["The quick fox", "jumps over the tired dog."]);
  assert.equal(r.conflicts.length, 0);
});

test("merge3: new lines on both sides at the same place are no conflict; code and table cells merge by their words", () => {
  const add = merge3(parseDoc("One.\n"), doc("One.\n\nMine.\n"), parseDoc("One.\n\nTheirs.\n"));
  assert.deepEqual(words(add.blocks), ["One.", "Mine.", "Theirs."]);
  assert.equal(add.conflicts.length, 0);
  const code = merge3(parseDoc("```js\na = 1\nb = 2\n```\n"), doc("```js\na = 10\nb = 2\n```\n"), parseDoc("```js\na = 1\nb = 20\n```\n"));
  assert.deepEqual(code.blocks.map((b) => b.text), ["a = 10\nb = 20"]);
  const t = (rows) => `| ${rows.map((r) => r.join(" | ")).join(" |\n| ").replace("\n", "\n| --- | --- |\n")} |\n`;
  const table = merge3(parseDoc(t([["H", "K"], ["a", "b"]])), doc(t([["H", "K"], ["mine", "b"]])), parseDoc(t([["H", "K"], ["new", "row"], ["a", "theirs"]])));
  assert.deepEqual(words(table.blocks), ["H\tK\nnew\trow\nmine\ttheirs"]);
});

test("merge3: the same word changed two ways isn't made into a third word", () => {
  assert.equal(mergeText("a cat sat", "a cut sat", "a bat sat"), null);
  assert.equal(mergeText("a cat", "a cart", "a cast"), null);
  assert.equal(mergeText("We ship", "We ship today", "We ship now"), "We ship now today");
});
