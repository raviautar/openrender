// Captions from a text (viewer/motion-say.js): how it is cut, where a voice speaks and pauses, each line over its stretch
// of the speech, and what stays when captions that are there get other words.
import test from "node:test";
import assert from "node:assert/strict";
import { captionLines, talk, fitTo, byReading, keepTimes, overChanges, voicesOf, heardIn, pace } from "../viewer/motion-say.js";
import { saidOps } from "../viewer/motion-edit.js";
import { applyOps } from "../viewer/motion-ops.js";
import { layoutOf, placed } from "../viewer/motion-time.js";
import { hum, LINES, GAPS } from "./hum.mjs";

const FULL = process.env.FULL === "1";
const inOrder = (list, total = Infinity) => list.forEach((c, i) => { assert.ok(c.to > c.from, `${i}: ${c.from} to ${c.to}`); assert.ok(c.from >= (list[i - 1]?.to ?? 0) - 1e-9, `${i} starts after the one before it`); assert.ok(c.to <= total + 1e-9); });

test("a text is cut into captions: a line each, a long one at its sentences, commas and words", () => {
  assert.deepEqual(captionLines("One.\n\n  Two   words \r\nThree"), ["One.", "Two words", "Three"]);
  assert.deepEqual(captionLines("Every morning, forty loaves leave the oven before the street wakes up. Marta has been here since three."), ["Every morning, forty loaves leave the oven before the street wakes up.", "Marta has been here since three."]);
  for (const l of captionLines("Ask for Dr. Smith at the desk on 3. March, or call before that if you can't come in person. She knows.")) assert.doesNotMatch(l, /(Dr|3)\.$/);
  const long = "the quick brown fox jumps over the lazy dog ".repeat(9).trim(), cut = captionLines(long);
  assert.equal(cut.join(" "), long); assert.ok(cut.every((l) => l.length <= 84 && l.length > 20), JSON.stringify(cut.map((l) => l.length)));
  const thai = "あ".repeat(200); assert.equal(captionLines(thai).join(""), thai);
  assert.deepEqual(captionLines(long, { keep: new Set([long]) }), [long]);      // one that is there as it is isn't cut behind their back
  assert.deepEqual(captionLines(" \n "), []);
});

test("each line gets its own stretch of the speech, whatever the pauses at commas", () => {
  for (const [gaps, opt, most] of [[GAPS, {}, 0.12], [[0.25, 0.3, 0.24, 0.26, 0.25, 0.3], { seed: 11 }, 0.3], [GAPS, { noise: 0.02, seed: 5 }, 0.2]]) {
    const v = hum(LINES, gaps, opt), spans = talk(v.samples, v.rate), list = fitTo(LINES, spans, { total: v.seconds });
    assert.deepEqual(list.map((c) => c.text), LINES); inOrder(list, v.seconds);
    list.forEach((c, i) => assert.ok(Math.abs(c.from + (c.from ? 0.08 : 0) - v.starts[i]) <= most, `line ${i} starts at ${c.from}, it is said at ${v.starts[i].toFixed(2)}`));
    list.forEach((c, i) => assert.ok(c.to >= v.ends[i] - most, `line ${i} stays until it is said`));
  }
});

test("silence, one long hum and more lines than there is speech", () => {
  assert.deepEqual(talk(new Float32Array(16000), 16000), []); assert.deepEqual(talk(new Float32Array(0), 16000), []);
  assert.deepEqual(fitTo(LINES, []), []); assert.deepEqual(fitTo([], [[0, 1]]), []);
  const flat = fitTo(LINES, [[1, 9]], { total: 10 }); assert.equal(flat.length, 6); inOrder(flat, 10);
  const many = fitTo(Array(60).fill("word"), [[0, 1], [1.4, 2]], { total: 3 }); assert.equal(many.length, 60); inOrder(many, 3); assert.ok(pace(many) > 21);
  const read = byReading(LINES, { from: 2, total: 60 }); inOrder(read, 60); assert.equal(read[0].from, 2); assert.ok(pace(read) < 15);
  inOrder(byReading(LINES, { from: 0, total: 3 }), 3);
});

test("a voice is found among the sounds, and only what is heard of it counts", () => {
  const m = { size: [100, 100], fps: 30, scenes: [{ id: "a", length: 20, elements: [] }], captions: [], sounds: [
    { id: "bed", name: "Song", src: "assets/song.mp3", at: 0, duck: { under: "v2" } }, { id: "v2", name: "Take 2", src: "assets/x.m4a", at: 5, start: 1, length: 3 },
    { id: "pop", name: "Pop", src: "assets/pop.wav", at: 1 }, { id: "v3", name: "Take 2", src: "assets/x.m4a", at: 10, start: 6 }] };
  const list = voicesOf(m, layoutOf(m), (src) => /pop/.test(src));
  assert.deepEqual(list.map((v) => v.src), ["assets/x.m4a", "assets/song.mp3"]);
  // cut in two and moved: each half is heard where it is now
  assert.deepEqual(heardIn(list[0], [[0, 0.9], [1.5, 2.5], [3.5, 7]]), [[5.5, 6.5], [7.5, 8], [10, 11]]);
});

test("other words in captions that are there: what isn't touched keeps its times, its scene and its line breaks", () => {
  const m = { size: [100, 100], fps: 30, scenes: [{ id: "a", length: 4, elements: [] }, { id: "b", length: 10, elements: [] }], sounds: [], captions: [
    { id: "c1", from: 0.5, to: 2, text: "One" }, { id: "c2", scene: "b", from: 1, to: 2, text: "Two\nlines" }, { id: "c3", scene: "b", from: 2, to: 5, text: "Three" }] }, L = layoutOf(m);
  const now = m.captions.map((c) => ({ id: c.id, from: placed(c, L), to: placed(c, L, "to"), text: c.text })), after = (...lines) => applyOps(m, saidOps(m, keepTimes(lines, now, { total: 14 }), L)).motion.captions;
  assert.deepEqual(saidOps(m, keepTimes(["One", "Two lines", "Three"], now), L), []);
  assert.deepEqual(after("One", "Two lines", "Drei"), [...m.captions.slice(0, 2), { ...m.captions[2], text: "Drei" }]);
  assert.deepEqual(after("One", "Three"), [m.captions[0], m.captions[2]]);
  const more = after("One", "Two lines", "Three", "Four"); assert.deepEqual(more.slice(0, 3), m.captions); assert.equal(more[3].from, 9); assert.ok(more[3].to > 10 && more[3].to <= 14);
  // no room between two: the one before it gives some
  const tight = after("One", "Two lines", "New", "Three"); assert.deepEqual(tight.find((c) => c.id === "c3"), m.captions[2]); assert.equal(tight.length, 4);
  // reworded and followed by a new one: it keeps its own times, the new one gets room after it
  const reworded = after("One", "Two lines", "Three it is", "Four"); assert.deepEqual(reworded[2], { ...m.captions[2], text: "Three it is" }); assert.ok(reworded[3].from >= 9 && reworded[3].to - reworded[3].from >= 1);
  assert.deepEqual(after(), []);
});

test("random edits of random captions: every line is there once, in order, and an untouched one is as it was", () => {
  let s = 9;
  const rnd = (n) => (s = (s * 16807) % 2147483647) % n;
  for (let r = 0; r < (FULL ? 20000 : 400); r++) {
    let t = rnd(20) / 10;
    const now = Array.from({ length: rnd(7) }, (_, i) => { const from = t, to = from + 0.5 + rnd(30) / 10; t = to + (rnd(3) ? rnd(20) / 10 : 0); return { id: `c${i}`, from, to, text: `line ${rnd(5)} ${"x".repeat(rnd(30))}`.trim() }; });
    const lines = now.map((c) => c.text);
    for (let k = rnd(4); k > 0; k--) { const at = rnd(lines.length + 1); if (rnd(2)) lines.splice(at, 0, `new ${rnd(9)}`); else lines.splice(at, 1 + rnd(2)); }
    const got = keepTimes(lines, now, { total: t + 5 });
    assert.deepEqual(got.map((c) => c.text), lines); inOrder(got.map((c) => ({ from: Math.round(c.from * 1000) / 1000, to: Math.round(c.to * 1000) / 1000 })));
    const ids = got.map((c) => c.id).filter(Boolean); assert.equal(new Set(ids).size, ids.length);
    if (lines.join() === now.map((c) => c.text).join()) assert.deepEqual(got, now);
  }
});

test("the captions card over captions that changed meanwhile: each side's own changes stay, a line both changed is told", () => {
  const C = (...l) => l.map((text, i) => ({ id: `c${i + 1}`, from: i * 3, to: i * 3 + 3, text })), was = C("Forty loavs", "Baked at five", "Sold by noon");
  const over = (lines, now) => overChanges(lines, was, now), set = (i, text) => was.map((c, k) => (k === i ? { ...c, text } : c));
  assert.deepEqual(over(["Forty loaves", "Baked at five", "Sold by noon"], [...set(1, "Baked at six"), { id: "c4", from: 9, to: 12, text: "Closed on Monday" }]), { lines: ["Forty loaves", "Baked at six", "Sold by noon", "Closed on Monday"], clash: [] });
  assert.deepEqual(over(["Forty loavs", "Baked at seven", "Sold by noon"], set(1, "Baked at six")), { lines: ["Forty loavs", "Baked at seven", "Sold by noon"], clash: [{ mine: "Baked at seven", theirs: "Baked at six" }] });
  assert.deepEqual(over(["Forty loavs", "Sold by noon"], set(1, "Baked at six")), { lines: ["Forty loavs", "Baked at six", "Sold by noon"], clash: [{ mine: null, theirs: "Baked at six" }] }, "taken out here, changed there");
  assert.deepEqual(over(["Forty loavs", "Baked at seven", "Sold by noon"], [was[0], was[2]]), { lines: ["Forty loavs", "Baked at seven", "Sold by noon"], clash: [{ mine: "Baked at seven", theirs: null }] }, "changed here, taken out there");
  assert.deepEqual(over(["Forty loavs", "Baked at five", "Still warm", "Sold by noon"], [was[0], was[2]]), { lines: ["Forty loavs", "Still warm", "Sold by noon"], clash: [] }, "a new line stays where it was put");
  assert.deepEqual(over([], [...was, { id: "c4", from: 9, to: 12, text: "Closed" }]), { lines: ["Closed"], clash: [] });
  assert.deepEqual(overChanges(["Hello"], [], C("There first")), { lines: ["Hello", "There first"], clash: [] });
});

test("the same over random changes on both sides: nothing of one side's is lost, and only a line both changed is told", () => {
  let a = 11; const r = (n) => { a = (a * 1103515245 + 12345) & 0x7fffffff; return Math.floor((a / 0x7fffffff) * n) % n; };
  for (let s = 0; s < 1500; s++) {
    // every word is one of a kind, so a changed line is known as the one it was by the words it keeps. In every other
    // round lines are taken out here, in the rest new ones put in: a new line in the place of one taken out is that one, reworded
    const was = Array.from({ length: r(7) }, (_, i) => ({ id: `c${i + 1}`, from: i * 3, to: i * 3 + 3, text: `alpha${i} beta${i} gamma${i} delta${i}` })), told = [], want = new Set(), not = new Set(), lines = [], now = [];
    for (const c of was) {
      const mine = s % 2 ? r(4) : 1 + r(3), theirs = r(4), m = mine === 0 ? null : mine === 1 ? c.text.replace("beta", `HIS${s}x`) : c.text, t = theirs === 0 ? null : theirs === 1 ? c.text.replace("gamma", `AGENT${s}x`) : c.text;
      if (m != null) lines.push(m); if (t != null) now.push({ ...c, text: t });
      if (s % 2 === 0 && r(6) === 0) { const n = `mine only ${s} ${lines.length} ${c.id}`; lines.push(n); want.add(n); }
      if (r(6) === 0) { const n = { id: `n${c.id}`, from: c.to, to: c.to, text: `theirs only ${s} ${c.id}` }; now.push(n); want.add(n.text); }
      if (m === c.text) (t == null ? not : want).add(t ?? c.text); else if (t === c.text) (m == null ? not : want).add(m ?? c.text); else if (m != null || t != null) { told.push([m, t]); want.add(m ?? t); }
    }
    const o = overChanges(lines, was, now), said = JSON.stringify({ s, was: was.map((c) => c.text), lines, now: now.map((c) => c.text), o });
    assert.deepEqual([...o.lines].sort(), [...want].sort(), said); assert.ok(!o.lines.some((l) => not.has(l)), said);
    assert.deepEqual(o.clash.map((c) => [c.mine, c.theirs]).sort(), told.sort(), said);
    // each side's own order stays
    for (const side of [lines, now.map((c) => c.text)]) { const x = side.filter((l) => o.lines.includes(l)); assert.deepEqual(o.lines.filter((l) => x.includes(l)), x, said); }
  }
});
