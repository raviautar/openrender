// Two writers in one doc: merging their texts (viewer/doc-merge.js), and an Undo that takes back only this person's
// own change (viewer/doc-history.js), in the real editor and the real page on the fake DOM.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

test("merge3: a word written beside one the other person changes stays whole, whatever letters the two share", () => {
  const put = (b, m, t) => { const r = merge3(parseDoc(b), withIds(parseDoc(m)), parseDoc(t)); return serializeDoc(r.blocks) + (r.conflicts.length ? "(both)" : ""); };
  assert.equal(put("Room 25 is free", "Room 295 25 is free", "Room 325 is free"), "Room 295 325 is free\n");
  assert.equal(put("Room 25 is free", "Room 325 is free", "Room 295 25 is free"), "Room 295 325 is free\n");
  assert.equal(put("The cat sat", "The cart cat sat", "The cast sat"), "The cart cast sat\n");
  assert.equal(put("The cat sat", "The cat cart sat", "The cast sat"), "The cast cart sat\n");
  assert.equal(put("The plan holds", "The plan holds", "The plans hold"), "The plans hold\n");
  assert.equal(put("The plan holds", "The plans hold", "The replan holds"), "The replans hold\n");
  // One wrote in the middle of what the other wrote anew: both, one under the other, as before.
  assert.equal(put("One two three four", "One two new three four", "One other four"), "One two new three four\n\nOne other four\n(both)");
});

test("merge3: a number both changed is never a third one, nor its halves: both are kept", () => {
  const put = (b, m, t) => { const at = (x) => `It is ${x} now`, r = merge3(parseDoc(at(b)), withIds(parseDoc(at(m))), parseDoc(at(t))); return [r.conflicts.length, ...r.blocks.map((x) => plainOf(x).slice(6, -4))].join(" | "); };
  for (const [b, m, t] of [["4", "40", "34"], ["1.5", "1.75", "2.5"], ["1,000", "1,500", "21,000"], ["12:30", "12:45", "13:30"], ["4", "40", "4.5"], ["2026-12-25", "2026-12-26", "2026-11-25"], ["Q1", "Q10", "FQ1"]])
    assert.equal(put(b, m, t), `1 | ${m} | ${t}`);
  assert.equal(put("4 to 5", "40 to 5", "4 to 50"), "0 | 40 to 50", "two numbers, each changed by one");
  assert.equal(put("1.5 kg", "1.75 kg", "1.5 kilos"), "0 | 1.75 kilos");
  assert.equal(mergeText("Sold 10 today.", "Sold 100 today.", "Sold 210 today."), null);
});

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

test("merge3: a paragraph one side deleted and the other changed stays, and is named with who deleted it", () => {
  const B = ["Alpha one two three.", "Beta four five six.", "Gamma seven eight.", "End."], md = (l) => l.join("\n\n") + "\n";
  const mine = (l) => withIds(parseDoc(md(l))), changed = B.with(1, "Beta four FIVE six."), less = B.filter((_, i) => i !== 1), fewer = [B[0], B[3]];
  for (const [a, b, want, who] of [[changed, less, changed, false], [less, changed, changed, true], [changed, fewer, [B[0], changed[1], B[3]], false], [fewer, changed, [B[0], changed[1], B[3]], true]]) {
    const r = merge3(parseDoc(md(B)), mine(a), parseDoc(md(b)));
    assert.deepEqual([r.blocks.map(plainOf), r.back.map((x) => [plainOf(x.b), x.mine]), r.conflicts.length], [want, [[changed[1], who]], 0]);
    assert.ok(r.blocks.includes(r.back[0].b));
  }
  // Deleted and left alone, joined to the line above, moved, rewritten: nothing to say.
  for (const [a, b] of [[B.with(0, "Alpha one."), less], [changed, [B[0] + " " + B[1], B[2], B[3]]], [changed, [B[0], B[2], B[3], B[1]]], [changed, B.with(1, "Something else entirely now.")], [B.with(1, ""), less]])
    assert.deepEqual(merge3(parseDoc(md(B)), mine(a), parseDoc(md(b))).back, []);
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
    "the same block, in the middle of my words": ["# Plan\n\nFirst.\n\nSecond line here, and NOT mine.\n\n- one\n- two\n", ["Plan", "First.", "Second line here NOT.", "one", "two"]],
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

test("undo: a word of mine an agent changed stays theirs, with its space: never run into the sentence before", () => {
  const before = doc("Alpha.\n\nEnd.\n"), typed = change(before, 0, say("Alpha. Beta gamma."));
  assert.deepEqual(words(revert(before, typed, come(typed, "Alpha. Delta gamma.\n\nEnd.\n")).blocks), ["Alpha. Delta", "End."]);
  const term = doc("The term ends here.\n"), more = change(term, 0, say("The term ends here. Notice by email counts."));
  assert.deepEqual(words(revert(term, more, come(more, "The term ends here. Notice by registered post counts.\n")).blocks), ["The term ends here. registered post"]);
  const q = doc("Is it so?\n"), asked = change(q, 0, say("Is it so? Yes it is."));
  assert.deepEqual(words(revert(q, asked, come(asked, "Is it so? Yes it was.\n")).blocks), ["Is it so? was"]);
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

test("editor: Undo says so when someone moved most of the words it would take back; their lines stay as they are", () => {
  const SAID = "Some of your words stay: someone moved them or changed their lines.";
  const at = (fn) => {
    const d = openDoc("The plan is simple and short.\n\nSecond line here.\n\nThird line here.\n");
    d.base = d.md();
    d.caret(0, 28); press(d, " budget roadmap hiring launch");
    d.base = d.md();
    agent(d, fn);
    zed(d);
    return [lines(d).join(" "), d.said()];
  };
  const [text, said] = at(() => "Second line here, budget roadmap.\n\nThird line here, hiring launch.\n\nThe plan is simple and short.\n");
  assert.ok(["budget", "roadmap", "hiring", "launch"].every((w) => text.includes(w)), text);
  assert.deepEqual(said, [SAID]);
  for (const fn of [(md) => md, (md) => md.replace("Third", "Third, agent:"), (md) => "Top.\n\n" + md, (md) => md + "\nThe budget and the launch are theirs.\n", (md) => md.replace(" budget roadmap hiring launch", "")]) {
    const [, none] = at(fn);
    assert.deepEqual(none, [], String(fn));
  }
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

// ---------- the whole page (viewer/doc.js) and a server

const heard = new Map();
globalThis.addEventListener = (t, fn) => { if (!heard.has(t)) heard.set(t, []); heard.get(t).push(fn); };
globalThis.scrollTo ??= () => {};
const hear = (t, e = {}) => { for (const fn of heard.get(t) || []) fn({ type: t, preventDefault() { this.stopped = true; }, ...e }); };

// The doc API as lib/docs.mjs answers it, in memory. net(call) may wait or throw first; every write is told to the page.
function server(tabs) {
  const text = new Map(Object.entries(tabs)), title = new Map(Object.keys(tabs).map((t) => [t, t.toUpperCase()]));
  const S = {
    text, title, calls: [], page: null, net: null, suggestions: [], versions: new Map(), kept: new Map(), saved: new Map(),
    tell: (tab, client) => S.page?.onChange(`doc/${tab}.md`, { tab, hash: hashText(text.get(tab)), client, version: "v" }),
    // An agent writes a tab.
    agent(tab, fn) { text.set(tab, fn(text.get(tab))); return S.tell(tab); },
    drop(tab) { text.delete(tab); return S.page?.onChange("doc.json", {}); },
  };
  const answer = (status, data) => ({ ok: status < 400, status, statusText: "", json: async () => data });
  globalThis.fetch = async (url, o = {}) => {
    // A page of an earlier test, still trying to save: its server is gone, and this one isn't it.
    if (S.id && !url.startsWith(`/api/artifacts/${S.id}/`)) throw new TypeError("Failed to fetch");
    const method = o.method || "GET", body = o.body ? JSON.parse(o.body) : null, at = url.replace(/^\/api\/artifacts\/x\d*\/doc/, "");
    const call = { method, at, body, tab: /^\/tabs\/([^/?]+)(?:\?.*)?$/.exec(at)?.[1] };
    S.calls.push(call);
    await S.net?.(call);
    if (at === "") return answer(200, { tabs: [...text.keys()].map((id) => ({ id, title: title.get(id), headings: [] })), fonts: null });
    if (at === "/tabs") { const id = "n" + S.calls.length; text.set(id, ""); title.set(id, body.title || "Tab"); return answer(200, { tab: id, title: title.get(id) }); }
    if (at.startsWith("/suggestions")) {
      const id = /^\/suggestions\/([^/]+)\/accept$/.exec(at)?.[1];
      if (!id) return answer(200, { items: S.suggestions });
      const s = S.suggestions.find((x) => x.id === id);
      S.suggestions = S.suggestions.filter((x) => x !== s);
      text.set(s.tab, text.get(s.tab).replace(s.quote, s.text));
      S.tell(s.tab);
      return answer(200, { accepted: id, hash: hashText(text.get(s.tab)) });
    }
    if (at === "/versions") return answer(200, [...S.versions.keys()].map((id) => ({ id, at: "2026-01-01T00:00:00Z", author: { name: "Me", kind: "person" } })));
    if (at === "/assets") return answer(200, []);
    if (at.startsWith("/versions/")) {
      const id = at.split("/")[2], md = S.versions.get(id);
      if (!at.endsWith("/restore")) return answer(200, { id, tabs: [...text.keys()].map((t) => ({ id: t, title: t })), md, previous: null });
      for (const [t, v] of Object.entries(md)) { text.set(t, v); S.tell(t); }
      return answer(200, { restored: id });
    }
    const had = (tab, base, sent) => { const l = S.saved.get(tab) || [], k = Math.max(-1, ...(sent || []).map((h) => l.lastIndexOf(h))); return k > l.lastIndexOf(base) ? l[k] : null; };
    if (call.tab) {
      if (method === "DELETE") { text.delete(call.tab); S.page?.onChange("doc.json", {}); return answer(200, {}); }
      if (!text.has(call.tab)) return answer(404, { error: "no tab" });
      const now = text.get(call.tab);
      const q = new URLSearchParams(at.split("?")[1] || "");
      if (method === "GET") return answer(200, { tab: call.tab, markdown: now, hash: hashText(now), had: had(call.tab, q.get("base"), q.get("sent")?.split(",")) });
      if (body.base !== hashText(now)) return answer(409, { error: "changed", markdown: now, hash: hashText(now), had: had(call.tab, body.base, body.sent) });
      text.set(call.tab, body.markdown);
      S.saved.set(call.tab, [...(S.saved.get(call.tab) || []), hashText(body.markdown)]);
      S.tell(call.tab, body.client);
      const r = answer(200, { hash: hashText(body.markdown) });
      if (call.lost) throw new TypeError("Failed to fetch");
      return r;
    }
    return answer(200, {});
  };
  return S;
}

let pages = 0;
// (Each doc has its own id: pages of earlier tests are still there, and write their drafts to the same storage.)
async function openPage(S, { hash = "#tab=t1", id = S.id ??= "x" + pages } = {}) {
  openDoc("x\n", { reload: true });          // (its stage and listeners go: the page below is the real one)
  document._listeners.clear(); heard.clear();
  document.body.innerHTML = `<div class="topbar"><div class="title-wrap"></div><div class="spacer"></div><button id="more-btn"></button></div>
    <div class="subbar"><div class="left"></div><div class="right"><span id="comments-split"><button id="comments-btn"></button><button id="comments-more"></button></span></div></div><div id="toolbar"></div>`;
  document.visibilityState = "visible";
  location.hash = hash;
  const { startDoc } = await import("../viewer/doc.js");
  const threads = { state: { user: { name: "Me" }, threads: [] }, comments: () => [], thread: () => null, load: async () => {}, subscribe() {}, moveAnchor: async () => {} };
  const page = await startDoc({ id, title: "Doc " + pages++ }, { threads, onPanel() {}, chat: () => null, info: {} });
  S.page = page;
  const E = page.E, root = E.root;
  const at = (i, n) => { root.focus(); E.setSel({ bid: E.blocks[i].id, off: n }); };
  const d = {
    page, E, root, S,
    // Typed at the end of line i (or after n characters).
    write(i, text, n = plainOf(E.blocks[i]).length) { at(i, n); press(d, text); },
    key: (key, o = {}) => fire(root, "keydown", { key, code: "", ...o }),
    lines: () => E.blocks.map(plainOf),
    open: (tab) => page.side.state && fire(document.querySelector(`.doc-outline-pinned [data-tab="${tab}"] .ol-name`), "click"),
    toasts: () => document.querySelectorAll(".toast").map((t) => t.textContent).join(" | "),
    unload() { const e = { stopped: false, preventDefault() { this.stopped = true; } }; for (const fn of heard.get("beforeunload") || []) fn(e); return e.stopped; },
  };
  page.setOutlineShown(true);
  return d;
}
const until = async (fn, what = String(fn)) => { for (let i = 0; i < 400; i++) { if (await fn()) return; await tick(10); } assert.fail("never: " + what); };
const offline = () => { throw new TypeError("Failed to fetch"); };
const gate = () => { let open; const p = new Promise((r) => { open = r; }); return { p, open }; };

test("page: typing unsaved, an agent's write arrives, Cmd+Z, the autosave: the agent's words are still on the server and mine are gone", async () => {
  const S = server({ t1: "# Plan\n\nMy line.\n\nLast.\n" }), d = await openPage(S);
  d.write(1, " typed");
  await S.agent("t1", () => "# Plan\n\nMy line. Agent here.\n\nAgent line.\n\nLast.\n");
  assert.deepEqual(d.lines(), ["Plan", "My line. Agent here. typed", "Agent line.", "Last."]);
  await until(() => /typed/.test(S.text.get("t1")));
  zed(d);
  await until(() => !/typed/.test(S.text.get("t1")));
  assert.equal(S.text.get("t1"), "# Plan\n\nMy line. Agent here.\n\nAgent line.\n\nLast.\n");
  zed(d, true);
  await until(() => /typed/.test(S.text.get("t1")));
  assert.match(S.text.get("t1"), /My line\. Agent here\. typed\n\nAgent line\./);
});

test("page: the same when the agent's write is met by a refused save (409)", async () => {
  const S = server({ t1: "One.\n\nTwo.\n" }), d = await openPage(S);
  d.write(0, " mine");
  S.text.set("t1", "One.\n\nTwo, agent.\n\nThree.\n");          // no event came
  await until(() => /mine/.test(S.text.get("t1")));
  assert.equal(S.text.get("t1"), "One. mine\n\nTwo, agent.\n\nThree.\n");
  zed(d);
  await until(() => !/mine/.test(S.text.get("t1")));
  assert.equal(S.text.get("t1"), "One.\n\nTwo, agent.\n\nThree.\n");
});

test("page: a paragraph one deletes while another changes it stays, and the page says who did what", async () => {
  const S = server({ t1: "One.\n\nTwo is here.\n\nThree.\n" }), d = await openPage(S);
  d.write(1, " More.");
  await S.agent("t1", () => "One.\n\nThree.\n");
  assert.deepEqual(d.lines(), ["One.", "Two is here. More.", "Three."]);
  assert.ok(d.toasts().includes("Someone deleted this part while you were changing it. It's still here."));
  assert.ok(d.E.els.get(d.E.blocks[1].id).classList.contains("conflict"), "and shows which");
  await until(() => S.text.get("t1") === "One.\n\nTwo is here. More.\n\nThree.\n");
  for (const t of document.querySelectorAll(".toast")) t.remove();
  d.E.removeBlock(d.E.blocks[1].id);
  await S.agent("t1", (md) => md.replace("More", "Even more"));
  assert.deepEqual(d.lines(), ["One.", "Two is here. Even more.", "Three."]);
  assert.ok(d.toasts().includes("A part you deleted is back: someone changed it."));
});

test("page: a deletion kept from an earlier visit that met a change says so when the page is opened again", async () => {
  const S = server({ t1: "One.\n\nTwo is here.\n\nThree.\n" }), d = await openPage(S);
  S.net = offline;
  d.E.removeBlock(d.E.blocks[1].id);
  await tick(5);
  hear("pagehide");
  await tick(5);
  S.net = null;
  S.text.set("t1", "One.\n\nTwo is here, changed.\n\nThree.\n");
  const e = await openPage(S);
  assert.deepEqual(e.lines(), ["One.", "Two is here, changed.", "Three."]);
  assert.ok(e.toasts().includes("A part you deleted is back: someone changed it."));
});

test("page: each tab has its own Undo after switching away and back, over what an agent wrote in it meanwhile", async () => {
  const S = server({ t1: "First tab.\n", t2: "Second tab.\n" }), d = await openPage(S);
  d.write(0, " mine");
  d.open("t2");
  await until(() => d.page.currentTab() === "t2");
  assert.match(S.text.get("t1"), /mine/, "saved on the way out");
  assert.equal(d.E.canUndo, false, "nothing to undo here yet");
  d.write(0, " too");
  await S.agent("t1", (md) => "Agent.\n\n" + md);
  d.open("t1");
  await until(() => d.page.currentTab() === "t1");
  assert.deepEqual(d.lines(), ["Agent.", "First tab. mine"]);
  zed(d);
  assert.deepEqual(d.lines(), ["Agent.", "First tab."]);
  zed(d);
  assert.deepEqual(d.lines(), ["Agent.", "First tab."]);
  d.open("t2");
  await until(() => d.page.currentTab() === "t2");
  zed(d);
  assert.deepEqual(d.lines(), ["Second tab."]);
  await until(() => S.text.get("t1") === "Agent.\n\nFirst tab.\n" && S.text.get("t2") === "Second tab.\n");
});

test("page: a save that fails is tried again by itself, said once, and the page warns before it closes", async () => {
  const S = server({ t1: "One.\n" }), d = await openPage(S);
  S.net = (c) => { if (c.method === "PUT") offline(); };
  d.write(0, " mine");
  await until(() => S.calls.filter((c) => c.method === "PUT").length >= 1);
  await tick(20);
  const puts = () => S.calls.filter((c) => c.method === "PUT").length;
  assert.equal(d.unload(), true);
  await tick(20);          // (the page tries once more as it closes; it stayed)
  const n = puts();
  S.net = null;
  await until(() => puts() > n, "another try with nothing typed");
  await until(() => /mine/.test(S.text.get("t1")));
  assert.deepEqual(document.querySelectorAll(".toast").map((t) => t.textContent).filter((t) => /Not saved/.test(t)), ["Not saved: OpenRender can't be reached. Your words stay here and are saved as soon as it works again."]);
  assert.equal(d.unload(), false);
});

test("page: back online, the words go at once", async () => {
  const S = server({ t1: "One.\n" }), d = await openPage(S);
  S.net = offline;
  d.write(0, " mine");
  await until(() => S.calls.filter((c) => c.method === "PUT").length >= 1);
  S.net = null;
  hear("online");
  await tick(100);
  assert.equal(S.text.get("t1"), "One. mine\n");
});

test("page: a tab left while its save fails keeps its words, and they are saved later, also over an agent's write (409)", async () => {
  const S = server({ t1: "First.\n", t2: "Second.\n" }), d = await openPage(S);
  S.net = (c) => { if (c.method === "PUT" && c.tab === "t1") offline(); };
  d.write(0, " mine");
  d.open("t2");
  await until(() => d.page.currentTab() === "t2");
  assert.deepEqual(d.lines(), ["Second."]);
  assert.equal(d.unload(), true, "still unsaved, on a tab not shown");
  d.open("t1");
  await until(() => d.page.currentTab() === "t1");
  assert.deepEqual(d.lines(), ["First. mine"]);
  d.open("t2");
  await until(() => d.page.currentTab() === "t2");
  S.text.set("t1", "Agent.\n\nFirst.\n");
  S.net = null;
  hear("online");
  await until(() => S.text.get("t1") === "Agent.\n\nFirst. mine\n");
  assert.equal(S.text.get("t2"), "Second.\n");
  assert.deepEqual(d.lines(), ["Second."]);
});

test("page: words typed while another tab is being fetched, or while a save is under way, are saved to their own tab", async () => {
  const S = server({ t1: "First.\n", t2: "Second.\n" }), d = await openPage(S);
  const g = gate();
  S.net = (c) => (c.method === "GET" && c.tab === "t2" ? g.p : null);
  d.open("t2");
  await until(() => S.calls.some((c) => c.tab === "t2"));
  d.write(0, " late");
  g.open();
  await until(() => d.page.currentTab() === "t2");
  await until(() => S.text.get("t1") === "First. late\n");
  assert.equal(S.text.get("t2"), "Second.\n");
  const p = gate();
  S.net = (c) => (c.method === "PUT" ? p.p : null);
  d.write(0, " one");
  const saving = S.calls.length;
  await until(() => S.calls.slice(saving).some((c) => c.method === "PUT"));
  d.write(0, " two");
  d.open("t1");
  await tick(30);
  p.open(); S.net = null;
  await until(() => d.page.currentTab() === "t1");
  assert.equal(S.text.get("t2"), "Second. one two\n");
});

test("page: a save that went through but whose answer never came isn't merged with itself", async () => {
  const S = server({ t1: "One.\n" }), d = await openPage(S);
  S.net = (c) => { if (c.method === "PUT" && !S.once) { S.once = true; c.lost = true; } };
  d.write(0, " first");
  await until(() => /first/.test(S.text.get("t1")));
  d.write(0, " second");
  await S.agent("t1", (md) => md + "\nAgent.\n");
  await until(() => /second/.test(S.text.get("t1")));
  assert.equal(S.text.get("t1"), "One. first second\n\nAgent.\n");
});

test("page: a tab an agent deletes while it is written in goes on as a new tab with every word, and its Undo; with nothing unsaved it is just gone", async () => {
  const S = server({ t1: "First.\n", t2: "Second.\n", t3: "Third.\n" }), d = await openPage(S);
  d.write(0, " mine");
  await S.drop("t1");
  await until(() => [...S.text.values()].includes("First. mine\n"));
  const id = d.page.currentTab();
  assert.deepEqual([S.text.get(id), S.title.get(id), S.text.has("t1")], ["First. mine\n", "T1", false]);
  zed(d);
  await until(() => S.text.get(id) === "First.\n");
  await S.drop(id);
  await until(() => d.page.currentTab() === "t2");
  assert.deepEqual([...S.text.keys()], ["t2", "t3"], "nothing unsaved: it is just gone");
});

test("page: an agent's write waits until the letters being composed are done", async () => {
  const S = server({ t1: "One.\n\nTwo.\n" }), d = await openPage(S);
  d.write(0, " a");
  fire(d.root, "compositionstart", { data: "" });
  const el = d.E.els.get(d.E.blocks[0].id);
  await S.agent("t1", () => "One, agent.\n\nTwo.\n\nThree.\n");
  await tick(700);
  assert.ok(d.E.els.get(d.E.blocks[0].id) === el, "the line isn't drawn again");
  assert.deepEqual(d.lines(), ["One. a", "Two."]);
  const s = getSelection();
  s.anchorNode.data += "\u00e9"; s.setBaseAndExtent(s.anchorNode, s.anchorNode.data.length, s.anchorNode, s.anchorNode.data.length);
  fire(d.root, "compositionend", { data: "\u00e9" });
  await until(() => d.lines().length === 3);
  assert.deepEqual(d.lines(), ["One, agent. a\u00e9", "Two.", "Three."]);
  await until(() => S.text.get("t1") === "One, agent. a\u00e9\n\nTwo.\n\nThree.\n");
});

test("page: find and replace with Match case and Whole words, as in Word; ⌘G steps on", async () => {
  const S = server({ t1: "Cats and cat food. Concatenate the cat list.\n" }), d = await openPage(S);
  assert.equal((await d.page.findIn("cat")).length, 4, "any case, any part of a word");
  assert.equal((await d.page.findIn("cat", { case: true })).length, 3);
  assert.equal((await d.page.findIn("cat", { whole: true })).length, 2);
  assert.equal(await d.page.replaceIn("cat", "dog", true, null, { whole: true }), 2);
  assert.deepEqual(d.lines(), ["Cats and dog food. Concatenate the dog list."]);
  d.E.undo();
  assert.equal(await d.page.replaceIn("Cat", "Dog", true, null, { case: true }), 1);
  assert.deepEqual(d.lines(), ["Dogs and cat food. Concatenate the cat list."]);
});

test("page: after Replace all, closing Find leaves the caret before the new words, none of them picked", async () => {
  const S = server({ t1: "On Tuesday we go.\n\nBack on Tuesday.\n" }), d = await openPage(S), id = d.E.blocks[0].id;
  d.E.setSel({ bid: id, off: 3 }, { bid: id, off: 10 });
  assert.equal(await d.page.replaceIn("Tuesday", "Thursday", true), 2);
  d.page.refocus();
  const sel = d.E.getSel();
  assert.deepEqual([sel.collapsed, sel.a.off], [true, 3]);
  // closed without a replace, what was picked is picked still
  d.E.setSel({ bid: id, off: 3 }, { bid: id, off: 11 });
  d.page.refocus();
  assert.equal(d.E.getSel().collapsed, false);
});

test("page: a suggestion whose very figure he changed since says what is there now; Accept all leaves it, Accept on its card puts it in over his", async () => {
  const S = server({ t1: "The rent is 870 a month.\n\nOrder the lamps.\n" });
  const ag = { name: "Agent", kind: "agent" };
  S.suggestions = [
    { id: "s1", tab: "t1", kind: "text", before: "The rent is ", quote: "900", after: " a month.", text: "950", hint: 0, blockText: "The rent is 900 a month.", author: ag, replies: [] },
    { id: "s2", tab: "t1", kind: "text", before: "Order the ", quote: "lamps", after: ".", text: "chairs", hint: 1, blockText: "Order the lamps.", author: ag, replies: [] },
  ];
  const d = await openPage(S);
  await until(() => document.querySelectorAll(".mcard.sg").length === 2, "both cards");
  const card = (id) => [...document.querySelectorAll(".mcard.sg")].find((c) => c.textContent.includes(id === "s1" ? "950" : "chairs"));
  assert.match(card("s1").querySelector(".mc-note")?.textContent || "", /It says “870” here now.*Accept all leaves it/);
  assert.equal(card("s2").querySelector(".mc-note"), null, "the other has no note");
  d.page.side.openPanel();
  await until(() => !!document.querySelector(".dp-acc"), "Accept all");
  fire(document.querySelector(".dp-acc"), "click");
  await until(() => d.lines()[1] === "Order the chairs.", "the other is taken");
  await until(() => /Accepted 1 suggestion\. 1 waits for a look/.test(d.toasts()), "said: one waits");
  const accepts = () => S.calls.filter((c) => /\/accept$/.test(c.at));
  assert.deepEqual(accepts().map((c) => c.at), ["/suggestions/s2/accept"], "Accept all left the one over his figure");
  assert.equal(d.lines()[0], "The rent is 870 a month.");
  d.page.side.closePanel();
  await until(() => !!card("s1")?.querySelector(".mc-accept") && !card("s2"), "its card is still there, the other gone");
  fire(card("s1").querySelector(".mc-accept"), "click");
  await until(() => accepts().length === 2, "taken from its card");
  assert.deepEqual(accepts()[1].body, { over: true }, "asked over his, from the card that showed it");
});

test("page: a suggestion whose line can't be told any more says so, on its card and in the panel; no Accept, and Accept all leaves it", async () => {
  const S = server({ t1: "Rent Leiden 300 a month\n\nOrder the lamps.\n" });
  const ag = { name: "Agent", kind: "agent" };
  S.suggestions = [
    { id: "s1", tab: "t1", kind: "text", before: "Rent Gouda ", quote: "300", after: " a month", text: "400", hint: 1, blockText: "Rent Gouda 300 a month", lost: "Rent Gouda 300 a month", author: ag, replies: [] },
    { id: "s2", tab: "t1", kind: "text", before: "Order the ", quote: "lamps", after: ".", text: "chairs", hint: 1, blockText: "Order the lamps.", line: "Order the lamps.", author: ag, replies: [] },
  ];
  const d = await openPage(S);
  await until(() => document.querySelectorAll(".mcard.sg").length === 1, "the other's card alone beside the text");
  d.page.side.openPanel();
  await until(() => !!document.querySelector(".dp-acc"), "Accept all");
  const row = [...document.querySelectorAll(".dp-item.sgi")].find((x) => x.textContent.includes("400"));
  assert.match(row.textContent, /Which line it is for can't be told any more/);
  fire(document.querySelector(".dp-acc"), "click");
  await until(() => /Accepted 1 suggestion\. 1 waits for a look/.test(d.toasts()), "said: one waits");
  assert.deepEqual(S.calls.filter((c) => /\/accept$/.test(c.at)).map((c) => c.at), ["/suggestions/s2/accept"]);
  assert.deepEqual(d.lines(), ["Rent Leiden 300 a month", "Order the chairs."], "the line like it as it was");
  fire([...document.querySelectorAll(".dp-item.sgi")].find((x) => x.textContent.includes("400")), "click");
  await until(() => !!document.querySelector(".mcard.sg.on"), "its card opens from the panel");
  const card = document.querySelector(".mcard.sg.on");
  assert.match(card.querySelector(".mc-note").textContent, /Which line this is for can't be told any more.*It read “Rent Gouda 300 a month”\. Reject it, or ask for it again\./);
  assert.equal(card.querySelector(".mc-accept"), null, "no Accept"); assert.ok(card.querySelector(".mc-reject"), "Reject");
});

test("page: Accept, Restore this version and Replace all are each one Cmd+Z, which leaves an agent's later words", async () => {
  const S = server({ t1: "One old.\n\nTwo old.\n" });
  S.suggestions = [{ id: "s1", tab: "t1", kind: "text", before: "One ", quote: "old", after: ".", text: "new", hint: 0, blockText: "One old.", author: { name: "Agent", kind: "agent" }, replies: [] }];
  const d = await openPage(S);
  d.write(1, " Typed.");
  await until(() => /Typed/.test(S.text.get("t1")));
  fire(document.querySelector(".mc-accept"), "click");
  await until(() => d.lines()[0] === "One new.");
  await S.agent("t1", (md) => md + "\nAgent.\n");
  zed(d);
  assert.deepEqual(d.lines(), ["One old.", "Two old. Typed.", "Agent."]);
  zed(d, true);
  assert.deepEqual(d.lines(), ["One new.", "Two old. Typed.", "Agent."]);
  await until(() => S.text.get("t1") === "One new.\n\nTwo old. Typed.\n\nAgent.\n");

  assert.equal(await d.page.replaceIn("o", "0", true), 3);
  await S.agent("t1", (md) => md.replace("Agent.", "Agent, later."));
  zed(d);
  assert.deepEqual(d.lines(), ["One new.", "Two old. Typed.", "Agent, later."]);
  await until(() => S.text.get("t1") === "One new.\n\nTwo old. Typed.\n\nAgent, later.\n");

  S.versions.set("v1", { t1: "The very first text.\n" });
  await d.page.openHistory();
  fire(document.querySelector(".dp-item.ver"), "click");
  await until(() => document.querySelector(".vb-restore"));
  fire(document.querySelector(".vb-restore"), "click");
  await until(() => d.lines()[0] === "The very first text.");
  d.E.undo();
  assert.deepEqual(d.lines(), ["One new.", "Two old. Typed.", "Agent, later."]);
});

test("page: while suggesting, tabs, the page's width and earlier versions wait for Editing; the title doesn't", async () => {
  const S = server({ t1: "One.\n", t2: "Two.\n" });
  S.versions.set("v1", { t1: "Before.\n", t2: "Two.\n" });
  S.id = "x" + pages;
  localStorage.setItem(`oa-doc-mode-${S.id}`, "suggest");
  const d = await openPage(S);
  const tab = () => document.querySelector('.doc-outline-pinned [data-tab="t2"]');
  const pick = (label) => { fire(tab().querySelector(".ol-more"), "click"); fire(document.querySelectorAll(".menu button").find((x) => x.textContent.includes(label)), "click"); };
  S.calls.length = 0;
  pick("Delete"); pick("Rename");
  fire(document.querySelector(".doc-outline-pinned .ol-new"), "click");
  await d.page.openHistory();
  fire(document.querySelector(".dp-item.ver"), "click");
  await until(() => document.querySelector(".vb-restore"));
  fire(document.querySelector(".vb-restore"), "click");
  await tick(20);
  for (const what of ["delete a tab", "rename a tab", "add a tab", "restore a version"]) assert.ok(d.toasts().includes(`Switch to Editing to ${what}`), what);
  assert.ok(!document.querySelector("dialog") && !document.querySelector(".ol-input"));
  assert.deepEqual(S.calls.filter((c) => c.method !== "GET").map((c) => c.at), []);
  assert.deepEqual([...S.text], [["t1", "One.\n"], ["t2", "Two.\n"]]);
  document.querySelector(".doc-title").textContent = "New name";
  fire(document.querySelector(".doc-title"), "blur", { bubbles: false });
  assert.match(localStorage.getItem(`oa-doc-title-${S.id}`) || "", /New name/, "on its way to be saved");
});

test("page: one Outline button; Escape closes its list, also from inside it, but first a tab's menu or name", async () => {
  const d = await openPage(server({ t1: "# Head\n\nOne.\n", t2: "Two.\n" })), btn = document.querySelector("#doc-outline-btn"), card = () => document.querySelector(".outline-card");
  assert.equal(document.querySelectorAll("button").filter((b) => /^Tabs and outline/.test(b.getAttribute("aria-label"))).length, 1);
  const esc = (el) => fire(el, "keydown", { key: "Escape" });
  d.root.focus();
  fire(btn, "click"); assert.ok(card()); assert.equal(btn.getAttribute("aria-expanded"), "true");
  esc(d.root); assert.ok(!card()); assert.ok(document.activeElement === d.root, "the writing goes on where it was");
  btn.focus(); fire(btn, "click"); card().querySelector(".ol-name").focus();
  fire(card().querySelector(".ol-more"), "click"); assert.ok(document.querySelector(".menu"));
  esc(document.activeElement); assert.ok(card() && !document.querySelector(".menu"));
  esc(document.activeElement); assert.ok(!card()); assert.ok(document.activeElement === btn);
  assert.equal(btn.getAttribute("aria-expanded"), "false");
  esc(d.root);
  fire(btn, "click"); assert.ok(card(), "and it opens again");
});

test("page: in full screen, where the bars go, the Outline button stays by itself, and goes back after", async () => {
  await openPage(server({ t1: "# Head\n\nOne.\n", t2: "Two.\n" }));
  const btn = document.querySelector("#doc-outline-btn"), bar = document.querySelector(".subbar .left"), card = () => document.querySelector(".outline-card");
  const full = (on) => { document.body.classList.toggle("oa-full", on); for (const fn of heard.get("resize") || []) fn({ type: "resize" }); };
  assert.ok(bar.contains(btn));
  full(true);
  assert.ok(btn.parentNode === document.body, "out of the bar that goes");
  fire(btn, "click"); assert.ok(card().querySelector('[data-tab="t2"]'), "the tabs can still be picked");
  full(false);
  assert.ok(!card() && bar.contains(btn) && bar.firstElementChild === btn);
  assert.match(readFileSync(new URL("../viewer/doc.css", import.meta.url), "utf8"), /body\.oa-full > #doc-outline-btn \{[^}]*position: fixed/);
});

test("page: words a save never got through for are there when the page is opened again", async () => {
  const S = server({ t1: "One.\n\nTwo.\n" }), d = await openPage(S);
  S.net = (c) => { if (c.method === "PUT") offline(); };
  d.write(0, " mine");
  await until(() => S.calls.some((c) => c.method === "PUT"));
  await tick(20);
  S.text.set("t1", "One.\n\nTwo, agent.\n");
  S.net = null;
  const S2 = server(Object.fromEntries(S.text)), again = await openPage(S2, { id: S2.id = S.id });
  assert.deepEqual(again.lines(), ["One. mine", "Two, agent."]);
  await until(() => S2.text.get("t1") === "One. mine\n\nTwo, agent.\n");
  const S3 = server(Object.fromEntries(S2.text)), third = await openPage(S3, { id: S3.id = S.id });
  assert.deepEqual(third.lines(), ["One. mine", "Two, agent."]);
  assert.equal(third.E.canUndo, false);
});

// ---------- the saves alone (viewer/doc-sync.js)

const { createSync, browserDrafts } = await import("../viewer/doc-sync.js");
const storageOf = (m) => ({ get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k) });
const { createHistory } = await import("../viewer/doc-history.js");
// An editor with no page: the words are set from outside.
function plainEditor() {
  const E = {
    blocks: [], hist: createHistory(), composing: false, markdown: () => serializeDoc(E.blocks),
    setBlocks(list, { history = null } = {}) { E.blocks = withIds(list); E.hist = history || createHistory(); },
    leave() { E.hist.leave(E.hist.capture(E.blocks)); return { blocks: E.blocks, history: E.hist }; },
    replaceKeepingCaret(list) { E.blocks = withIds(list); },
  };
  return E;
}
function files(o) {
  const F = { text: new Map(Object.entries(o)), puts: [], saved: [] };
  const none = () => Object.assign(new Error("no tab"), { status: 404 });
  const had = (sent) => (sent?.length ? { had: F.saved.findLast((h) => sent.includes(h)) ?? null } : {});
  F.get = async (tab, { sent } = {}) => { if (!F.text.has(tab)) throw none(); return { tab, markdown: F.text.get(tab), hash: hashText(F.text.get(tab)), ...had(sent) }; };
  F.put = async (tab, md, base, sent) => {
    F.puts.push([tab, md]);
    if (F.down) throw new TypeError("Failed to fetch");
    if (!F.text.has(tab)) throw none();
    const now = F.text.get(tab);
    if (base !== hashText(now)) throw Object.assign(new Error("changed"), { status: 409, data: { markdown: now, hash: hashText(now), ...had(sent) } });
    F.text.set(tab, md); F.saved.push(hashText(md));
    return { hash: hashText(md) };
  };
  return F;
}

test("saves: a tab the person deletes takes its unsaved words along; not deleted after all, they are saved", async () => {
  const F = files({ t1: "One.\n", t2: "Two.\n" }), E = plainEditor(), sync = createSync({ E, withIds, get: F.get, put: F.put });
  await sync.open("t1");
  E.blocks = change(E.blocks, 0, say("One, unsaved."));
  assert.equal(sync.dirty, true);
  sync.deleting("t1");
  assert.equal(sync.dirty, false);
  await sync.save();
  assert.equal(F.puts.length, 0);
  sync.deleting("t1", false);
  await sync.save();
  assert.equal(F.text.get("t1"), "One, unsaved.\n");
  sync.deleting("t1");
  F.text.delete("t1");
  let made = 0;
  await sync.keepTabs(["t2"], async () => { made++; return "t9"; });
  await sync.open("t2");
  assert.deepEqual([made, sync.tab, sync.dirty], [0, "t2", false]);
});

test("saves: a tab is deleted while another one is on its way to the screen: the page still has what was typed in it, and it is saved when it isn't deleted after all", async () => {
  const F = files({ t1: "One.\n", t2: "Two.\n" }), E = plainEditor(), sync = createSync({ E, withIds, get: F.get, put: F.put, delay: 1e6 });
  await sync.open("t1");
  E.blocks = change(E.blocks, 0, say("One, mine."));
  sync.deleting("t1");
  await sync.open("t2");
  assert.deepEqual([F.text.get("t1"), sync.text("t1"), sync.text("t2"), sync.text("t3")], ["One.\n", "One, mine.\n", "Two.\n", null]);
  sync.deleting("t1", false);                                          // (somebody wrote in it: it stays)
  assert.equal(await sync.save(), true);
  assert.equal(F.text.get("t1"), "One, mine.\n");
  sync.deleting("t1");
  await sync.keepTabs(["t2"], async () => assert.fail("no new tab"));
  assert.deepEqual([sync.text("t1"), sync.dirty], [null, false]);
});

for (const first of ["the first window", "the second one"]) test(`saves: lines typed while the server was away, a second window takes them in and goes on in them, and ${first} saves first: every line is there once`, async () => {
  for (const [kept, on] of [["One.\n\nMilk\n\nEggs\n", "One.\n\nMilk\n\nEggs and ham\n"], ["One.\n\nMilk\n\nCall the printer Friday\n", "One.\n\nCall the printer before Friday noon\n"]]) {
    const F = files({ t1: "One.\n" }), store = new Map();
    const open = (name) => {
      const E = plainEditor();
      return { E, sync: createSync({ E, withIds, get: F.get, put: F.put, delay: 1e6, retries: [1e6], drafts: browserDrafts({ storage: () => storageOf(store), doc: "d", client: name }) }) };
    };
    const a = open("a"), b = open("b");
    await a.sync.open("t1");
    F.down = true;
    a.E.blocks = withIds(parseDoc(kept));
    await a.sync.save();
    await b.sync.open("t1");
    assert.equal(b.E.markdown(), kept);
    b.E.blocks = withIds(parseDoc(on));
    F.down = false;
    for (const w of first === "the first window" ? [a, b] : [b, a]) await w.sync.save();
    await a.sync.pull("t1"); await b.sync.pull("t1");
    assert.deepEqual([F.text.get("t1"), a.E.markdown(), b.E.markdown()], [on, on, on]);
    assert.deepEqual([...store.keys()].filter((k) => k.startsWith("oa-doc-draft-")), []);
  }
});

for (const [what, answer] of [["comes after the other has sent too", async (go) => { await go; }], ["never comes", async (go) => { await go; throw new TypeError("Failed to fetch"); }]]) test(`saves: two windows of a browser that hold the same words send them at the same moment when the line is back, and the answer to the first ${what}: they are there once`, async () => {
  const F = files({ t1: "One.\n\nTwo.\n" }), store = new Map();
  let go, late = null;
  const open = (name) => {
    const E = plainEditor(), put = async (...x) => { const r = await F.put(...x); if (late === name) { late = null; await answer(new Promise((r) => { go = r; })); } return r; };
    return { E, sync: createSync({ E, withIds, get: F.get, put, delay: 1e6, retries: [1e6], drafts: browserDrafts({ storage: () => storageOf(store), doc: "d", client: name }) }) };
  };
  const a = open("a"), b = open("b");
  await a.sync.open("t1");
  F.down = true;
  a.E.blocks = withIds(parseDoc("One.\n\nTwo.\n\nCall the printer\n"));
  await a.sync.save();
  await b.sync.open("t1");                                             // takes the line in
  a.E.blocks = withIds(parseDoc("Call the printer\n\nOne.\n\nTwo.\n"));          // moved to the top here
  b.E.blocks = withIds(parseDoc("One.\n\nTwo.\n\nCall the printer\n\nPay the rent\n"));
  await a.sync.save(); await b.sync.save();
  F.down = false; late = "a";
  const first = a.sync.save();
  while (!go) await new Promise(setImmediate);
  await b.sync.save();
  go(); await first;
  await a.sync.save(); await a.sync.pull("t1"); await b.sync.pull("t1");
  const all = "Call the printer\n\nOne.\n\nTwo.\n\nPay the rent\n";
  assert.deepEqual([F.text.get("t1"), a.E.markdown(), b.E.markdown()], [all, all, all]);
});

test("saves: words kept from the last visit come in on the lines that are there, so Undo takes those words out and leaves what others wrote where it is", async () => {
  const F = files({ t1: "One.\n\nTwo, an agent's.\n\nThree.\n" }), E = plainEditor(), kept = { md: "One, mine.\n\nTwo.\n\nThree.\n", baseMd: "One.\n\nTwo.\n\nThree.\n", baseHash: hashText("One.\n\nTwo.\n\nThree.\n"), sent: [] };
  let was = null;
  const put = E.replaceKeepingCaret;
  E.replaceKeepingCaret = (list, o) => { was = E.blocks; put(list, o); };
  const sync = createSync({ E, withIds, get: F.get, put: F.put, delay: 1e6, drafts: { all: () => [{ tab: "t1", key: "k", raw: JSON.stringify(kept), d: { ...kept } }] } });
  await sync.open("t1");
  assert.equal(E.markdown(), "One, mine.\n\nTwo, an agent's.\n\nThree.\n");
  assert.deepEqual(E.blocks.map((b) => b.id), was.map((b) => b.id));
});

test("saves: no server at all: tabs already opened still open, a new one says so and leaves the page where it was", async () => {
  const F = files({ t1: "One.\n", t2: "Two.\n", t3: "Three.\n" }), E = plainEditor();
  const said = [], get = (tab) => { if (F.down) throw new TypeError("Failed to fetch"); return F.get(tab); };
  const sync = createSync({ E, withIds, get: async (t) => get(t), put: F.put, failed: (e) => said.push(e.message) });
  await sync.open("t1"); await sync.open("t2");
  F.down = true;
  E.blocks = change(E.blocks, 0, say("Two, mine."));
  await assert.rejects(sync.open("t3"));
  assert.deepEqual([sync.tab, E.markdown()], ["t2", "Two, mine.\n"]);
  await sync.open("t1");
  assert.deepEqual([sync.tab, E.markdown(), sync.dirty], ["t1", "One.\n", true]);
  await sync.save();
  assert.equal(said.length, 1);
  F.down = false;
  F.text.set("t2", "Agent.\n\nTwo.\n");
  assert.equal(await sync.save(), true);
  assert.equal(F.text.get("t2"), "Agent.\n\nTwo, mine.\n");
});

test("saves: words that couldn't be saved and were taken back don't come back with the next visit; a tab opened again has no empty lines", async () => {
  const F = files({ t1: "One.\n", t2: "Two.\n" }), E = plainEditor(), kept = new Map();
  const sync = createSync({ E, withIds, get: F.get, put: F.put, drafts: { all: () => [...kept].map(([tab, d]) => ({ tab, d })), set: (t, d) => (d ? kept.set(t, d) : kept.delete(t)), drop: (f) => kept.delete(f.tab) } });
  await sync.open("t1");
  const was = E.blocks;
  F.down = true;
  E.blocks = change(was, 0, say("One, oops."));
  await sync.save();
  assert.equal(kept.get("t1").md, "One, oops.\n");
  E.blocks = was;
  await sync.save();
  assert.equal(kept.size, 0);
  E.blocks = [{ type: "p", inl: [], indent: 0, attrs: {}, id: nid() }, ...was];
  F.down = false;
  await sync.open("t2"); await sync.open("t1");
  assert.deepEqual(words(E.blocks), ["One."], "where find says a match is, it is");
});

test("saves: 60 tabs opened keep the last 20 and every one with unsaved words", async () => {
  const F = files(Object.fromEntries(Array.from({ length: 60 }, (_, i) => ["t" + i, `Tab ${i}.\n`]))), E = plainEditor(), got = [];
  const sync = createSync({ E, withIds, get: async (t) => { got.push(t); return F.get(t); }, put: F.put });
  F.down = true;
  for (let i = 0; i < 60; i++) { await sync.open("t" + i); if (i === 3) E.blocks = change(E.blocks, 0, say("Tab 3, unsaved.")); }
  const id = E.blocks[0].id;
  await sync.open("t45"); await sync.open("t59");
  assert.equal(E.blocks[0].id, id, "a tab kept is the same blocks");
  await sync.open("t3");
  assert.equal(E.markdown(), "Tab 3, unsaved.\n");
  F.down = false;
  await sync.save();
  assert.equal(F.text.get("t3"), "Tab 3, unsaved.\n");
});
