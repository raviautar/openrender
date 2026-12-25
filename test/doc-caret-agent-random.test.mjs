// An agent writes in the doc while he has his caret, or words selected, in one line among many that look alike
// ("Milk from the market", "Bread from the market"): random edits of the agent's around it (fixed seed). His caret stays
// in his own line, known by its id; what he types next lands there, and Backspace over his selection takes only his
// words, never joining two lines. Where the agent changed only what's after his caret, or only what's before it, his
// place in the line is the same (moved by what came before). Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDoc, fire } from "./doc-dom.mjs";
import { parseDoc, plainOf } from "../viewer/doc-md.js";
import { merge3, alike } from "../viewer/doc-merge.js";

const THINGS = ["Milk", "Bread", "Cheese", "Eggs", "Butter", "Rice", "Tea", "Jam"];
const ENDS = ["from the market", "from the market.", "at the shop", "from the bakery", "for the week"];
const WORDS = ["market", "bakery", "shop", "week", "the", "fresh", "two", "from"];

function rng(seed) {
  let s = seed >>> 0;
  const next = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
  return { n: (k) => Math.floor(next() * k), pick: (l) => l[Math.floor(next() * l.length)] };
}

// A key as the browser types it: into the text where the selection is, then input.
const press = (d, ch) => {
  const s = getSelection(), n = s.anchorNode, o = s.anchorOffset;
  if (n.nodeType === 3) { n.data = n.data.slice(0, o) + ch + n.data.slice(o); s.setBaseAndExtent(n, o + 1, n, o + 1); }
  else { const t = document.createTextNode(ch); n.insertBefore(t, n.childNodes[o] || null); s.setBaseAndExtent(t, 1, t, 1); }
  fire(d.root, "input", { inputType: "insertText", data: ch });
};
const CASES = Number(process.env.CASES || (process.env.FULL === "1" ? 5000 : 300));
test(`an agent's random edits around his caret or selection, ${CASES} times: his line, his place, his keys`, () => {
  const r = rng(20261225);
  const seen = { caret: 0, select: 0, mine: 0, near: 0, add: 0, del: 0, before: 0, after: 0 };
  for (let c = 0; c < CASES; c++) {
    const N = 6 + r.n(6), list = r.n(2) === 0;
    const lines = Array.from({ length: N }, () => `${r.pick(THINGS)} ${r.pick(ENDS)}`);
    const md = list ? lines.map((l) => `- ${l}`).join("\n") + "\n" : lines.join("\n\n") + "\n";
    const d = openDoc(md);
    const base = d.md();
    const i = 1 + r.n(N - 2), his = d.E.blocks[i].id, text = plainOf(d.E.blocks[i]);
    const selecting = r.n(3) === 0;
    let s0 = r.n(text.length + 1), s1 = s0;
    if (selecting) { s1 = Math.min(text.length, s0 + 1 + r.n(8)); if (s1 === s0) s0 = Math.max(0, s0 - 1); }
    if (selecting && s1 > s0) d.select(i, s0, i, s1); else { d.caret(i, s0); s1 = s0; }
    seen[s1 > s0 ? "select" : "caret"]++;
    // The agent: one to three edits on the doc as the server has it.
    let theirs = lines.slice(), mine = text, where = "none", hisAt = i;
    const at = [];
    for (let k = 1 + r.n(3); k > 0; k--) {
      const what = r.pick(["mine", "mine", "near", "near", "add", "del"]);
      if (what === "mine") {
        if (where !== "none") continue;   // (one change in his line, so where it is says what his place must be)
        const toks = mine.match(/\S+/g), w = r.pick(toks), pos = [...mine.matchAll(/\S+/g)].filter((m) => m[0] === w).map((m) => m.index);
        const p = r.pick(pos), nw = r.pick(WORDS.filter((x) => x !== w));
        mine = mine.slice(0, p) + nw + mine.slice(p + w.length);
        where = p + w.length <= s0 ? "before" : p >= s1 ? "after" : "over";
        at.push({ p, from: w, to: nw });
        theirs[hisAt] = mine;
      } else if (what === "near") {
        const j = Math.max(0, Math.min(theirs.length - 1, hisAt + (r.n(2) ? 1 : -1) * (1 + r.n(3))));
        if (j === hisAt) continue;
        theirs[j] = theirs[j].replace(/\S+$/, r.pick(WORDS));
      } else if (what === "add") {
        const j = r.n(theirs.length + 1);
        if (j <= hisAt) hisAt++;
        theirs.splice(j, 0, `${r.pick(THINGS)} ${r.pick(ENDS)}`);
      } else {
        const j = r.n(theirs.length);
        if (j === hisAt) continue;
        if (j < hisAt) hisAt--;
        theirs.splice(j, 1);
      }
      seen[what]++;
    }
    const theirMd = list ? theirs.map((l) => `- ${l}`).join("\n") + "\n" : theirs.join("\n\n") + "\n";
    const label = `case ${c}: line ${i} "${text}" ${s1 > s0 ? `selected ${s0}-${s1}` : `caret ${s0}`}, agent ${JSON.stringify(theirs)}`;
    const merged = merge3(parseDoc(base), d.E.blocks, parseDoc(theirMd)).blocks;
    d.E.replaceKeepingCaret(merged);
    const s = d.E.getSel();
    assert.ok(s, `${label}: no caret`);
    // (The agent's words for his line read as much like another line that was there (word for word the same, or one it
    // deleted or rewrote beside it): which one became which, the words can't say. The caret is in a line, nothing more.)
    const tie = lines.some((l, k) => k !== i && alike(l, mine) >= alike(text, mine));
    if (tie && (!d.E.byId(his) || plainOf(d.E.byId(his)) !== mine)) { seen.tie = (seen.tie || 0) + 1; continue; }
    assert.equal(s.a.bid, his, `${label}: the caret left his line for line ${d.E.indexOf(s.a.bid)} "${plainOf(d.E.byId(s.a.bid) || { inl: [] })}"`);
    assert.equal(s.f.bid, his, `${label}: the selection's end left his line`);
    const now = plainOf(d.E.byId(his));
    // (A line the agent put in beside his and his line rewritten can read either way round: the line kept as his is then
    // the one that reads most like it did. Nothing more to say about his place in it.)
    if (now !== mine) { assert.ok(alike(text, now) >= alike(text, mine), `${label}: his line "${now}", not the agent's "${mine}", reads less like "${text}"`); seen.tie = (seen.tie || 0) + 1; continue; }
    const [lo, hi] = [Math.min(s.a.off, s.f.off), Math.max(s.a.off, s.f.off)];
    if (where === "none" || where === "after") { assert.deepEqual([lo, hi], [s0, s1], `${label}: his place moved though nothing before it changed`); seen.after += where === "after"; }
    if (where === "before") { const dlt = at[0].to.length - at[0].from.length; assert.deepEqual([lo, hi], [s0 + dlt, s1 + dlt], `${label}: his place didn't move with the words before it`); seen.before++; }
    // His keys: a selection still in his line alone is what Backspace takes (the browser does that, within a line); a
    // letter typed at his caret lands in his line, none other.
    if (hi > lo) continue;
    press(d, "Q");
    const withQ = d.E.blocks.filter((b) => plainOf(b).includes("Q"));
    assert.deepEqual(withQ.map((b) => b.id), [his], `${label}: what he typed went to ${JSON.stringify(withQ.map(plainOf))}`);
    assert.equal(plainOf(d.E.byId(his)).indexOf("Q"), lo, `${label}: what he typed isn't where his caret was`);
  }
  assert.ok((seen.tie || 0) < CASES / 10, `${seen.tie} of ${CASES} could be read either way: the lines are too alike to test anything`);
  for (const [k, v] of Object.entries(seen)) if (k !== "tie") assert.ok(v > 0, `the random cases never had ${k}`);
});
