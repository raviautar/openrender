// A picture that is a while on its way up (a photo, a slow line) while he goes on writing: it goes in where he put it, his
// words stay whole and his caret stays with them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDoc, tick } from "./doc-dom.mjs";

const png = { name: "loaf.png", type: "image/png", size: 1 };
const lines = (E) => E.blocks.map((b) => (b.type === "image" ? `[${b.src}]` : b.rows ? "table" : (b.inl || []).map((r) => r.text ?? "").join("")));
// Put in with the caret in line i after off letters; meanwhile(E, write) while it is on its way: write(i, off, words) types
// there. -> the lines, and [the line the caret is in, how far]
async function late(md, i, off, meanwhile, files = [png]) {
  const d = await openDoc(md), { E } = d, go = [];
  d.sends = () => new Promise((r) => go.push(r));
  const write = (k, n, words) => { const at = { bid: E.blocks[k].id, off: n }; E.setSel(at); for (const ch of words) { d.input("insertText", ch); E.insertTextAt(E.getSel(), ch); } };
  E.setSel({ bid: E.blocks[i].id, off });
  const all = E.insertMediaAll(files);
  await tick(); await meanwhile(E, write, d);
  go.forEach((f) => f()); await all; await tick();
  const s = E.getSel();
  return { E, d, lines: lines(E), at: s && [lines(E)[E.indexOf(s.a.bid)], s.a.off] };
}
const MD = "Bread week\n\nRye on Monday\n\nOats on Friday\n", PIC = "[assets/loaf.png]";

test("he writes on in another line: the words stay whole, the caret where he writes", async () => {
  const r = await late(MD, 1, 13, (E, write) => write(0, 10, " and a word"));
  assert.deepEqual(r.lines, ["Bread week and a word", "Rye on Monday", PIC, "Oats on Friday"]);
  assert.deepEqual(r.at, ["Bread week and a word", 21]);
});
test("he writes on in the same line, after it: the picture comes before those words, the caret at their end", async () => {
  const r = await late(MD, 1, 13, (E, write) => write(1, 13, " and more"));
  assert.deepEqual(r.lines, ["Bread week", "Rye on Monday", PIC, " and more", "Oats on Friday"]);
  assert.deepEqual(r.at, [" and more", 9]);
});
test("before it in the same line: it stays behind the word it was put after", async () => {
  const r = await late(MD, 1, 3, (E, write) => write(1, 0, "Best "));
  assert.deepEqual(r.lines, ["Bread week", "Best Rye", PIC, " on Monday", "Oats on Friday"]);
  assert.deepEqual(r.at, ["Best Rye", 5]);
});
test("in the empty line it was put in: the picture, then his words", async () => {
  const d0 = "Bread week\n\nRye on Monday\n";
  const r = await late(d0, 1, 13, async (E, write) => write(1, 13, "!"));
  assert.equal(r.lines[2], PIC);
  const e = await openDoc("Bread week\n"), E = e.E; let go; e.sends = () => new Promise((r) => { go = r; });
  E.insertBlocks([{ type: "p", inl: [], indent: 0, attrs: {} }]); E.setSel({ bid: E.blocks[1].id, off: 0 });
  const all = E.insertMediaAll([png]); await tick();
  for (const ch of "Rye") E.insertTextAt(E.getSel(), ch);
  go(); await all;
  assert.deepEqual(lines(E), ["Bread week", PIC, "Rye"]);
  assert.deepEqual([lines(E)[E.indexOf(E.getSel().a.bid)], E.getSel().a.off], ["Rye", 3]);
});
test("its line is deleted meanwhile: it goes in under the one above, the caret stays", async () => {
  const r = await late(MD, 1, 13, (E, write) => { E.removeBlock(E.blocks[1].id); write(1, 14, " too"); });
  assert.deepEqual(r.lines, ["Bread week", PIC, "Oats on Friday too"]);
  assert.deepEqual(r.at, ["Oats on Friday too", 18]);
});
test("several, and he writes on elsewhere: all in their order, his words whole", async () => {
  const r = await late(MD, 1, 13, (E, write) => write(2, 14, " too"), [png, { ...png, name: "oats.png" }]);
  assert.deepEqual(r.lines, ["Bread week", "Rye on Monday", PIC, "[assets/oats.png]", "Oats on Friday too"]);
  assert.deepEqual(r.at, ["Oats on Friday too", 18]);
});
test("Undo takes the picture out and leaves his words", async () => {
  const r = await late(MD, 1, 13, (E, write) => write(0, 10, " and a word"));
  r.E.undo();
  assert.deepEqual(lines(r.E), ["Bread week and a word", "Rye on Monday", "Oats on Friday"]);
});
test("he waits for it: it is picked, as before, and what he types next goes under it", async () => {
  const r = await late(MD, 1, 13, () => {});
  assert.deepEqual(r.lines, ["Bread week", "Rye on Monday", PIC, "Oats on Friday"]);
  assert.equal(r.at?.[0], PIC);
});
