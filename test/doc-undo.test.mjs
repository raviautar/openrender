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

// ---------- taking a step back out

test("undo: theirs stays wherever it landed, and redo puts mine back beside it", () => {
  const before = doc("# Plan\n\nFirst.\n\nSecond line here.\n\n- one\n- two\n"), after = change(before, 2, say("Second line here, and mine."));
  const cases = {
    "another block": ["# Plan\n\nFirst, theirs.\n\nSecond line here, and mine.\n\n- one\n- two\n", ["Plan", "First, theirs.", "Second line here.", "one", "two"]],
    "a block above": ["New.\n\n# Plan\n\nFirst.\n\nSecond line here, and mine.\n\n- one\n- two\n", ["New.", "Plan", "First.", "Second line here.", "one", "two"]],
    "a block gone": ["# Plan\n\nSecond line here, and mine.\n\n- one\n- two\n", ["Plan", "Second line here.", "one", "two"]],
    "my block moved": ["# Plan\n\nFirst.\n\n- one\n- two\n\nSecond line here, and mine.\n", ["Plan", "First.", "one", "two", "Second line here."]],
    "the same block, other words": ["# Plan\n\nFirst.\n\nThe second line here, and mine. Theirs too.\n\n- one\n- two\n", ["Plan", "First.", "The second line here. Theirs too.", "one", "two"]],
    "the same block, in the middle of my words": ["# Plan\n\nFirst.\n\nSecond line here, and NOT mine.\n\n- one\n- two\n", ["Plan", "First.", "Second line here NOT .", "one", "two"]],
  };
  for (const [name, [md, want]] of Object.entries(cases)) {
    const now = come(after, md), r = revert(before, after, now);
    assert.deepEqual(words(r.blocks).map((s) => s.trim()), want, name);
    assert.ok(r.changed);
    const back = withIds(r.blocks);
    assert.deepEqual(words(revert(now, back, back).blocks), words(now), name + ": redo");
  }
});

test("undo: what I took out comes back; a step they wrote over has nothing left to take back", () => {
  const before = doc("Keep.\n\nThis sentence goes away for now.\n\nEnd.\n"), gone = change(before, 1, say("This goes."));
  assert.deepEqual(words(revert(before, gone, come(gone, "Keep!\n\nThis goes. Their words.\n\nEnd.\n")).blocks), ["Keep!", "This sentence goes away for now. Their words.", "End."]);
  const without = [before[0], before[2]].map(cloneBlock);
  assert.deepEqual(words(revert(before, without, come(without, "Keep.\n\nTheirs.\n\nEnd.\n")).blocks).sort(), ["End.", "Keep.", "Theirs.", "This sentence goes away for now."]);
  const typed = change(before, 0, say("Keep hello.")), over = come(typed, "Keep goodbye.\n\nThis sentence goes away for now.\n\nEnd.\n");
  assert.equal(revert(before, typed, over).changed, false, "my word is theirs now");
  const deleted = come(typed, "This sentence goes away for now.\n\nEnd.\n");
  assert.equal(revert(before, typed, deleted).changed, false, "my line is gone");
});

test("undo: my new block with their words in it keeps theirs; a rewritten block isn't picked apart", () => {
  const before = doc("One.\n"), after = [...before, ...doc("My new line about boats.\n")];
  const now = come(after, "One.\n\nMy new line about boats. They add this.\n");
  assert.deepEqual(words(revert(before, after, now).blocks).map((s) => s.trim()), ["One.", "They add this."]);
  const b2 = doc("x\n"), a2 = change(b2, 0, say("I went to the shop"));
  const now2 = a2.map((b) => ({ ...cloneBlock(b), inl: [{ text: "They closed the office" }] }));
  assert.deepEqual(words(revert(b2, a2, now2).blocks), ["They closed the office"]);
});

test("undo of a Return, a join, a move, a style, a deletion, in a doc they wrote in since", () => {
  const b = doc("Left side right side.\n\nOther line.\n\nThird one here.\n");
  const split = [{ ...cloneBlock(b[0]), inl: [{ text: "Left side" }] }, { ...cloneBlock(b[0]), id: nid(), inl: [{ text: "right side." }] }, b[1], b[2]].map(cloneBlock);
  assert.deepEqual(words(revert(b, split, come(split, "Left side\n\nright side, theirs.\n\nOther line.\n\nThird one here.\n")).blocks).map((s) => s.replace(/\s+/g, " ")), ["Left side right side, theirs.", "Other line.", "Third one here."]);
  assert.deepEqual(words(revert(split, b, come(b, "Left side right side, theirs.\n\nOther line.\n\nThird one here.\n")).blocks).map((s) => s.trim()), ["Left side", "right side, theirs.", "Other line.", "Third one here."]);
  const moved = [b[2], b[0], b[1]].map(cloneBlock);
  assert.deepEqual(words(revert(b, moved, come(moved, "Third one here, theirs.\n\nNew.\n\nLeft side right side.\n\nOther line.\n")).blocks), ["New.", "Left side right side.", "Other line.", "Third one here, theirs."]);
  const bold = change(b, 1, (x) => { x.inl = [{ text: "Other line.", b: true }]; });
  const r = revert(b, bold, come(bold, "Left side right side.\n\n**Other line.** More.\n\nThird one here.\n"));
  assert.deepEqual(r.blocks[1].inl, [{ text: "Other line. More." }]);
  const type = change(b, 1, (x) => { x.type = "h2"; });
  const t = revert(b, type, come(type, "Left side right side.\n\n## Other line, theirs.\n\nThird one here.\n"));
  assert.deepEqual([t.blocks[1].type, plainOf(t.blocks[1])], ["p", "Other line, theirs."]);
});

test("undo in code, a table, a checklist and a picture leaves what they changed there", () => {
  const code = doc("```js\none()\ntwo()\n```\n"), c2 = change(code, 0, (b) => { b.text = "one()\nmine()\ntwo()"; });
  assert.equal(revert(code, c2, come(c2, "```js\none()\nmine()\ntwo()\ntheirs()\n```\n")).blocks[0].text, "one()\ntwo()\ntheirs()");
  const table = doc("| H | K |\n| --- | --- |\n| a | b |\n"), row = change(table, 0, (b) => { b.rows[1][0] = [{ text: "mine" }]; b.rows.push([[{ text: "my" }], [{ text: "row" }]]); });
  const now = come(row, "| H | K | N |\n| --- | --- | --- |\n| new | row | 1 |\n| mine | theirs | 2 |\n| my | row | |\n");
  assert.equal(plainOf(revert(table, row, now).blocks[0]), "H\tK\tN\nnew\trow\t1\na\ttheirs\t2");
  const list = doc("- [ ] one\n- [ ] two\n"), tick = change(list, 0, (b) => { b.checked = true; });
  const r = revert(list, tick, come(tick, "- [x] one more\n- [x] two\n"));
  assert.deepEqual(r.blocks.map((b) => [plainOf(b), b.checked]), [["one more", false], ["two", true]]);
  const pic = doc("![alt](assets/a.png)\n"), small = change(pic, 0, (b) => { b.width = 50; });
  const p = revert(pic, small, come(small, '<img src="assets/a.png" alt="theirs" width="50%">\n'));
  assert.deepEqual([p.blocks[0].alt, p.blocks[0].width ?? null], ["theirs", null]);
});

test("undo, 2,000 seeded: with nothing from elsewhere it is exact; with their edits in between no word of theirs goes, and redo is exact", () => {
  for (let seed = 1; seed <= 2000; seed++) {
    const w = writer(seed), before = withIds(w.start()), after = withIds(w.edit(before, "m")), at = `seed ${seed}`;
    assert.equal(keys(revert(before, after, after).blocks), keys(before), `${at}: undo`);
    const now = come(after, serializeDoc(w.edit(again(after), "t").map((b) => ({ ...b, raw: null }))));
    const back = withIds(revert(before, after, now).blocks), left = tagged(back, "t");
    for (const x of tagged(now, "t")) assert.ok(left.has(x), `${at}: their ${x} is lost: ${words(now).join(" | ")} -> ${words(back).join(" | ")}`);
    assert.equal(keys(revert(now, back, back).blocks), keys(now), `${at}: redo`);
  }
});

// ---------- the editor

const { openDoc, fire, tick } = await import("./doc-dom.mjs");
// What a browser does with a key the editor leaves to it: the letters go in at the caret.
function press(d, text) {
  for (const ch of text) {
    const e = fire(d.root, "beforeinput", { inputType: "insertText", data: ch });
    if (e.defaultPrevented) continue;
    const s = getSelection();
    let n = s.anchorNode, o = s.anchorOffset;
    if (n.nodeType !== 3) { const t = document.createTextNode(""); n.insertBefore(t, n.childNodes[o] || null); n = t; o = 0; }
    n.data = n.data.slice(0, o) + ch + n.data.slice(o);
    s.setBaseAndExtent(n, o + 1, n, o + 1);
    fire(d.root, "input", { inputType: "insertText", data: ch });
  }
}
const zed = (d, shiftKey = false) => d.key("z", { metaKey: true, shiftKey });
// An agent's text comes in, as doc.js merges it.
function agent(d, fn) { const was = d.md(); d.E.replaceKeepingCaret(merge3(parseDoc(d.base ?? was), d.E.blocks, parseDoc(d.base = fn(d.base ?? was))).blocks); }
const lines = (d) => d.E.blocks.map(plainOf);

test("editor: typing, then an agent's write in three places, then one Cmd+Z: only my words go, the caret is where I typed, redo brings them back", () => {
  const d = openDoc("# Plan\n\nMy line.\n\nLast.\n");
  d.base = d.md();
  d.caret(1, 7);
  press(d, " here");
  assert.deepEqual(lines(d), ["Plan", "My line here.", "Last."]);
  agent(d, () => "Agent on top.\n\n# Plan\n\nMy line. Agent too.\n\nLast, agent.\n");
  assert.deepEqual(lines(d), ["Agent on top.", "Plan", "My line here. Agent too.", "Last, agent."]);
  zed(d);
  assert.deepEqual(lines(d), ["Agent on top.", "Plan", "My line. Agent too.", "Last, agent."]);
  assert.deepEqual([d.E.indexOf(d.E.getSel().a.bid), d.E.getSel().a.off], [2, 7]);
  assert.equal(d.E.undo(), false, "nothing more of mine");
  zed(d, true);
  assert.deepEqual(lines(d), ["Agent on top.", "Plan", "My line here. Agent too.", "Last, agent."]);
  zed(d);
  assert.deepEqual(lines(d), ["Agent on top.", "Plan", "My line. Agent too.", "Last, agent."]);
});

test("editor: a write that lands while typing: the typing before and after it is one step, and undo of an undo holds over more writes", () => {
  const d = openDoc("One.\n\nTwo.\n");
  d.base = d.md();
  d.caret(0, 3);
  press(d, " first");
  agent(d, () => "One.\n\nTwo, agent.\n");
  press(d, " second");
  assert.deepEqual(lines(d), ["One first second.", "Two, agent."]);
  zed(d);
  assert.deepEqual(lines(d), ["One.", "Two, agent."]);
  agent(d, (md) => md + "\nThree.\n");
  zed(d, true);
  assert.deepEqual(lines(d), ["One first second.", "Two, agent.", "Three."]);
  agent(d, (md) => "Zero.\n\n" + md);
  agent(d, (md) => md.replace("Two", "2"));
  zed(d);
  assert.deepEqual(lines(d), ["Zero.", "One.", "2, agent.", "Three."]);
});

test("editor: a step the agent wrote over is passed by in the same keypress", async () => {
  const d = openDoc("Aa.\n\nBb.\n");
  d.base = d.md();
  d.caret(0, 2); press(d, " one"); d.E.remember(true); d.E.changed();
  d.caret(1, 2); press(d, " two"); d.E.remember(true); d.E.changed();
  assert.deepEqual(lines(d), ["Aa one.", "Bb two."]);
  agent(d, () => "Aa.\n\nSomething else.\n");
  // (Both changed "Bb.": the page keeps mine and theirs; then the agent clears mine.)
  d.base = d.md();
  agent(d, () => "Aa one.\n\nSomething else.\n");
  assert.deepEqual(lines(d), ["Aa one.", "Something else."]);
  zed(d);
  assert.deepEqual(lines(d), ["Aa.", "Something else."]);
});

test("editor: Return, a list, a moved block, a deleted block and a ticked box undo around an agent's writes", () => {
  const d = openDoc("Alpha beta.\n\n- [ ] task\n\nGamma.\n\nDelta.\n");
  const step = (run, theirs, after, back) => {
    d.base = d.md(); run(); agent(d, () => theirs(d.md()));
    assert.deepEqual(lines(d), after); zed(d); assert.deepEqual(lines(d), back);
    d.E.setBlocks(parseDoc("Alpha beta.\n\n- [ ] task\n\nGamma.\n\nDelta.\n"));
  };
  step(() => { d.caret(0, 5); d.input("insertParagraph"); d.base = d.md(); }, (md) => "Top.\n\n" + md, ["Top.", "Alpha", " beta.", "task", "Gamma.", "Delta."], ["Top.", "Alpha beta.", "task", "Gamma.", "Delta."]);
  step(() => { d.E.moveBlock(d.E.blocks[3].id, 0); d.base = d.md(); }, (md) => md + "\nEnd.\n", ["Delta.", "Alpha beta.", "task", "Gamma.", "End."], ["Alpha beta.", "task", "Gamma.", "Delta.", "End."]);
  step(() => { d.E.removeBlock(d.E.blocks[2].id); d.base = d.md(); }, (md) => md.replace("Delta", "Delta!"), ["Alpha beta.", "task", "Delta!."], ["Alpha beta.", "task", "Gamma.", "Delta!."]);
  step(() => { d.E.updateBlock(d.E.blocks[1].id, (b) => { b.checked = true; }); d.base = d.md(); }, (md) => md.replace("task", "task two"), ["Alpha beta.", "task two", "Gamma.", "Delta."], ["Alpha beta.", "task two", "Gamma.", "Delta."]);
});

test("editor: undo leaves blocks it doesn't touch as their author wrote them, and an opened toggle open", () => {
  const md = "Setext\n===\n\n*  odd   bullet\n\nMine.\n\n<details><summary>S</summary>\n\nInside.\n\n</details>\n";
  const d = openDoc(md);
  const start = d.md();
  d.caret(2, 4); press(d, " more");
  zed(d);
  assert.equal(d.md(), start);
  d.caret(2, 4); press(d, " more");
  d.E.setOpen(d.E.blocks[3], true);
  zed(d);
  assert.deepEqual([lines(d)[2], d.E.blocks[3].open], ["Mine.", true]);
});

test("editor: what the person did elsewhere on the page (a suggestion accepted, a version restored) is one Cmd+Z, and an agent's write after it stays", () => {
  const d = openDoc("One.\n\nTwo.\n");
  d.caret(0, 3); press(d, " typed");
  d.E.replaceKeepingCaret(merge3(parseDoc(d.md()), d.E.blocks, parseDoc("One typed.\n\nTwo, accepted.\n")).blocks, { own: true });
  d.base = d.md();
  agent(d, (x) => x + "\nAgent.\n");
  zed(d);
  assert.deepEqual(lines(d), ["One typed.", "Two.", "Agent."]);
  zed(d);
  assert.deepEqual(lines(d), ["One.", "Two.", "Agent."]);
});

test("editor: the caret in a line an agent rewrote, in a table under a new row, and in a line that is gone", () => {
  const d = openDoc("One.\n\nTwo words here.\n\n| H | K |\n| --- | --- |\n| a | bcd |\n");
  d.base = d.md();
  d.caret(1, 9);
  agent(d, (x) => x.replace("Two words", "Now two good words"));
  assert.deepEqual([d.E.indexOf(d.E.getSel().a.bid), plainOf(d.E.blocks[1]).slice(0, d.E.getSel().a.off)], [1, "Now two good words"]);
  d.E.setSel({ bid: d.E.blocks[2].id, off: 2, cell: [1, 1] });
  agent(d, (x) => x.replace("| a |", "| new | row |\n| a |"));
  assert.deepEqual([d.E.getSel().a.cell, d.E.getSel().a.off], [[2, 1], 2]);
  d.caret(1, 3);
  agent(d, (x) => x.replace("Now two good words here.\n\n", ""));
  assert.deepEqual([d.E.indexOf(d.E.getSel().a.bid), d.E.getSel().a.off], [0, 4]);
});

test("editor: two tabs each keep their own Undo, also when a tab changed meanwhile", () => {
  const d = openDoc("Tab one.\n");
  d.caret(0, 7); press(d, " mine");
  const one = d.E.leave(), md1 = d.md();
  d.E.setBlocks(parseDoc("Tab two.\n"));
  d.caret(0, 7); press(d, " other");
  const two = d.E.leave();
  assert.equal(d.E.undo() && lines(d)[0], "Tab two.");
  d.E.redo();
  d.E.setBlocks(merge3(parseDoc(md1), one.blocks, parseDoc("Agent.\n\nTab one mine.\n")).blocks, { history: one.history });
  assert.deepEqual(lines(d), ["Agent.", "Tab one mine."]);
  zed(d);
  assert.deepEqual(lines(d), ["Agent.", "Tab one."]);
  assert.equal(d.E.undo(), false, "never the other tab's words");
  d.E.setBlocks(two.blocks, { history: two.history });
  zed(d);
  assert.deepEqual(lines(d), ["Tab two."]);
});

test("editor: a long doc's 200 steps keep one copy of what didn't change", () => {
  const d = openDoc(Array.from({ length: 400 }, (_, i) => `Paragraph ${i}.`).join("\n\n"));
  for (let i = 0; i < 250; i++) d.E.updateBlock(d.E.blocks[i].id, (b) => { b.inl = [{ text: "now " + i }]; });
  let n = 0;
  while (d.E.undo()) n++;
  assert.equal(n, 200);
  assert.equal(lines(d)[49], "now 49");
  assert.equal(lines(d)[50], "Paragraph 50.");
});
