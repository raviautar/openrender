// Two people change one text at the same moment (viewer/word-merge.js, and lines with it in viewer/doc-merge.js): both
// changes go in where that is certain, and both versions are kept where it isn't (null here, conflicts in a doc). What a
// doc, a slide's words and notes, an artboard's and a dashboard's words are merged with. Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeText } from "../viewer/word-merge.js";
import { merge3 } from "../viewer/doc-merge.js";
import { parseDoc, plainOf } from "../viewer/doc-md.js";

let n = 0;
const md = (s) => s.replaceAll(" / ", "\n\n"), page = (s) => parseDoc(md(s)).map((b) => ({ ...b, id: "p" + n++ }));
const inDoc = (a, c, p) => { const r = merge3(parseDoc(md(a)), page(c), parseDoc(md(p))); return r.conflicts.length || r.back.length ? null : r.blocks.map(plainOf).join(" / "); };
const inText = (a, c, p) => mergeText(...[a, c, p].map((s) => s.replaceAll(" / ", "\n")))?.replaceAll("\n", " / ") ?? null;

const LINE = "Two lamps for the hall";
test("in one line at once: Return, a word taken out and a word changed next to each other all go in", () => {
  for (const [mine, theirs, want] of [
    ["Two green for the hall", "Two lamps / for the hall", "Two green / for the hall"],
    ["Two lamps hall", "Two lamps / for the hall", "Two lamps / hall"],
    ["Two lamps hall", "Two lamps for / the hall", "Two lamps / hall"],
    ["Two lamps for", "Two lamps for / the hall", "Two lamps for"],          // nothing is left for the new line
    ["Two lamps hall", "Two lamps for", "Two lamps"],                       // "the" went on both sides
    ["lamps for the hall", "Two chairs for the hall", "chairs for the hall"],
    ["Four lamps for the hall", "Two chairs for the hall", "Four chairs for the hall"],
    ["Two lamps / for the hall", "Two lamps big / for the hall", "Two lamps big / for the hall"],
  ]) for (const [a, b] of [[mine, theirs], [theirs, mine]]) for (const [where, merge] of [["a doc", inDoc], ["a text", inText]]) assert.equal(merge(LINE, a, b), want, `${where}: ${a} + ${b}`);
});

test("both wrote in the same words, or one after words the other took out: that isn't certain, both versions stay", () => {
  for (const [mine, theirs] of [
    ["Two green for the hall", "Two chairs for the hall"], ["Two lamps for the hall today", "Two lamps for"],
    ["Now two lamps for the hall", "lamps for the hall"], ["Two lamps", "for the hall"],
  ]) for (const [a, b] of [[mine, theirs], [theirs, mine]]) for (const merge of [inDoc, inText]) assert.equal(merge(LINE, a, b), null, `${a} + ${b}`);
});

test("a line one splits and the other shortens or writes in stays in its order, the first line of a doc too", () => {
  for (const [was, mine, theirs, want] of [
    ["We open at nine every day", "We open at nine", "We / open at nine every day", "We / open at nine"],
    ["- We open at nine every day / Bye", "- We open at nine / Bye", "- We / - open at nine every day / Bye", "We / open at nine / Bye"],
    ["We open at nine every day / Bring a bag of your own", "We open at nine / every day / Bring a bag of your own", "We open at nine every day Bring a bag of your own", "We open at nine / every day Bring a bag of your own"],
    ["Hello there / We open at nine every day / Bring a bag", "Hello there / We open at nine every day / Bring / a bag", "Hello there / We open at nine / every day / Bring a bag", "Hello there / We open at nine / every day / Bring / a bag"],
  ]) for (const [a, b] of [[mine, theirs], [theirs, mine]]) assert.equal(inDoc(was, a, b), want, `${a} + ${b}`);
});

// Every word is a word of its own, so each can be looked for.
const NAMES = "amber birch cedar delta ember fjord grove heath inlet jetty kiosk lemon maple north olive pearl quartz river stone tulip umber violet willow yarrow".split(" ");
const random = (seed) => { let s = (seed * 2654435761) >>> 0; const next = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; return (k) => Math.floor(next() * k); };
function step(R, was, who) {
  const l = was.map((x) => [...x]), i = R(l.length), w = l[i], k = R(5), at = R(w.length);
  if (k === 0) w.splice(at, 1 + R(3));
  else if (k === 1) w.splice(at, 1, `${who}a`);
  else if (k === 2) w.splice(R(w.length + 1), 0, `${who}a`, `${who}b`);
  else if (k === 3 && w.length > 1) l.splice(i, 1, w.slice(0, at || 1), w.slice(at || 1));
  else if (i) l.splice(i - 1, 2, [...l[i - 1], ...w]);
  return l.filter((x) => x.length);
}
for (const [what, merge, sep] of [["a doc", inDoc, " / "], ["a text", inText, " / "]]) test(`${what}, 6,000 pairs of changes: each word written is there once, each taken out is gone, the rest is there once and in order`, () => {
  let clash = 0;
  for (let seed = 1; seed <= 6000; seed++) {
    const R = random(seed), pool = [...NAMES], A = Array.from({ length: 1 + R(3) }, () => Array.from({ length: 2 + R(6) }, () => pool.splice(R(pool.length), 1)[0]));
    const [a, c, p] = [A, step(R, A, "mine"), step(R, A, "their")].map((l) => l.map((x) => x.join(" ")).join(sep));
    if (!c || !p) continue;
    const both = merge(a, c, p), say = `seed ${seed}: ${a}  ->  ${c}  +  ${p}  =  ${both}`;
    if (both == null) { clash++; continue; }
    const of = (s) => s.match(/[a-z]+/g), W = of(both), [wa, wc, wp] = [a, c, p].map(of);
    for (const x of new Set([...wa, ...wc, ...wp])) assert.equal(W.filter((y) => y === x).length, wa.includes(x) && !(wc.includes(x) && wp.includes(x)) ? 0 : 1, `${x}, ${say}`);
    for (const side of [wc, wp]) assert.deepEqual(W.filter((x) => side.includes(x)), side.filter((x) => W.includes(x)), say);
    assert.doesNotMatch(both, / {2}|^ | $|\/ \/|\/ $/, say);
  }
  assert.ok(clash < 6000 * 0.06, `${clash} kept as two versions`);
});
