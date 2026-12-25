// Which line is whose, for the suggestions that wait on a doc (lib/doc-lines.mjs): a suggestion changes its own line or it
// waits, whatever the person did to the lines round it since. Random orders with a fixed seed: lines much alike, put in,
// taken out, moved, swapped and reworded, under headings that move with what is under them, and the save before put back
// (Undo), one thing to a save or two; suggestions that change words, take a line out, add one after it, or change two
// lines at once. 600 orders, 20,000 with FULL=1. Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDoc, serializeDoc, plainOf, blockKey } from "../viewer/doc-md.js";
import { acceptInto, placeOf, lostLine } from "../viewer/doc-edits.js";
import { alike } from "../viewer/doc-merge.js";
import { linesTo, knowLines, carryLines } from "../lib/doc-lines.mjs";

const doc = (lines, list = false) => parseDoc(lines.map((t) => (list ? `- ${t}` : t)).join(list ? "\n" : "\n\n") + "\n");
const became = (a, b, list) => { const x = doc(a, list), y = doc(b, list), to = linesTo(x, y); return x.map((_, i) => to(i)); };
const text = (L, i, quote, to) => { const k = L[i].indexOf(quote); return { id: `s${i}`, kind: "text", before: L[i].slice(0, k), quote, after: L[i].slice(k + quote.length), text: to, hint: i, blockText: L[i] }; };

test("which line each became: put in above, changed, swapped, taken out, joined, split", () => {
  const L = ["Rent Leiden 300 a month", "Rent Gouda 300 a month", "Staff"];
  for (const list of [false, true]) {
    assert.deepEqual(became(L, ["Rent Delft 250 a month", L[0], `${L[1]} net`, L[2]], list), [1, 2, 3], "one like them put in above, his line changed");
    assert.deepEqual(became(L, [L[0], "Rent Gouda 350 a month", L[2]], list), [0, 1, 2], "a word changed");
    assert.deepEqual(became(L, [L[1], L[0], L[2]], list), [1, 0, 2], "swapped");
    assert.deepEqual(became(L, [L[0], L[2]], list), [0, -1, 1], "taken out");
    assert.deepEqual(became(L, ["Rent Gouda 350 a month", L[2]], list), [-1, 0, 1], "one taken out, the other changed");
    assert.deepEqual(became(L, [L[0], "Written anew", L[2]], list), [0, 1, 2], "written anew in its place");
  }
  const two = ["Costs", "To be agreed.", "To be agreed.", "End"];
  assert.deepEqual(became(two, ["Costs", "To be agreed.", "To be agreed on Monday.", "End"]), [0, 1, 2, 3], "one of two that read the same changed in its place");
  assert.deepEqual(became(two, ["Costs", "To be agreed.", "End"]), [0, -1, -1, 2], "one of two that read the same taken out: which one can't be told");
  assert.deepEqual(became(["One line.", "Two words here.", "End"], ["One line. Two words here.", "End"]), [0, 0, 1], "joined with the one over it");
  assert.deepEqual(became(L, ["Rent Leiden 300 a monthRent Gouda 300 a month", "Staff"]), [0, 0, 1], "joined, two much alike");
  assert.deepEqual(became(["Rent 450 a month", "Rent 450 a month without heating", "End"], ["Rent 450 a month without heating net", "End"]), [-1, 0, 1], "taken out, and the one under it, which had its words already, added to");
  const to = linesTo(doc(["Start", "We open on Monday. Tea is at four.", "End"]), doc(["Start", "We open on Monday.", "Tea is at four.", "End"]));
  assert.equal(to(1, { quote: "four", before: "Tea is at ", after: "." }), 2, "cut in two: the piece its words are in");
  assert.equal(to(1, { quote: "Monday", before: "We open on ", after: ". Tea is at four." }), 1);
});

test("a line that can't be told waits, says which it was, and is found again when it is put back", () => {
  const L = ["Costs", "Rent 300 a month", "Heating 90 a month"], was = doc(L), s = text(L, 1, "300", "400");
  knowLines([s], was);
  const without = doc(["Costs", "Heating 90 a month"]);
  carryLines([s], was, without);
  assert.equal(lostLine(s), "Rent 300 a month");
  assert.equal(placeOf(without, s), null);
  assert.throws(() => acceptInto(without, s), /which line this suggestion is for/);
  const back = doc(["Costs", "Heating 90 a month", "Rent 300 a month"]);
  carryLines([s], without, back);
  assert.equal(lostLine(s), null);
  acceptInto(back, s);
  assert.equal(serializeDoc(back), "Costs\n\nHeating 90 a month\n\nRent 400 a month\n");
});

test("the line above rewritten to begin with this one's words, and this one reworded, in one save: it waits", () => {
  const was = doc(["Ask Femke about Gouda.", "Rent 300 a month", "Ask Femke about Delft."]), s = text(["", "Rent 300 a month"], 1, "300", "975");
  knowLines([s], was);
  carryLines([s], was, doc(["Rent 300 a month without heating", "Rent 300 per month", "Ask Femke about Delft."]));
  assert.equal(lostLine(s), "Rent 300 a month");
});

test("a line taken out, words written elsewhere since, then Undo back to it: found in its old place, not the same words elsewhere; a version restored brings it back", () => {
  const L = ["Costs", "Rent 300 a month", "Heating 90 a month", "Staff"], out = ["Costs", "Heating 90 a month", "Staff"], on = [...out, "On Monday"];
  const lose = () => { const s = text(L, 1, "300", "400"); knowLines([s], doc(L)); carryLines([s], doc(L), doc(out)); carryLines([s], doc(out), doc(on)); assert.equal(lostLine(s), "Rent 300 a month"); return s; };
  let s = lose(); carryLines([s], doc(on), doc([...L, "On Monday"])); assert.equal(lostLine(s), null); assert.equal(s.hint, 1); assert.equal(s.round, undefined);
  s = lose(); carryLines([s], doc(on), doc([...on, "Rent 300 a month"])); assert.equal(lostLine(s), "Rent 300 a month", "the same words elsewhere, later: another line of his");
  s = text(L, 1, "300", "400"); knowLines([s], doc(L)); carryLines([s], doc(L), doc(["Costs", "Rent 350 a month", ...L.slice(2)])); carryLines([s], doc(["Costs", "Rent 350 a month", ...L.slice(2)]), doc(out));
  carryLines([s], doc(out), doc([...out, "Rent 300 a month"])); assert.equal(lostLine(s), "Rent 350 a month", "reworded, taken out, its older words written elsewhere");
  s = lose(); carryLines([s], doc(on), doc(["Rent 300 a month", "Other"]), undefined, { restored: true }); assert.equal(s.hint, 0);
});

test("the line taken out, then the line like it given its words: the suggestion waits; put back in its place, it is found", () => {
  const L = ["Costs", "Rent 300 a month", "Heating 80 a month", "Rent 300 per month", "End"], out = L.toSpliced(1, 1);
  const lose = () => { const s = text(L, 1, "300", "400"); knowLines([s], doc(L)); carryLines([s], doc(L), doc(out)); assert.equal(lostLine(s), "Rent 300 a month"); return s; };
  let s = lose(); carryLines([s], doc(out), doc(["Costs", "Heating 80 a month", "Rent 300 a month", "End"]));
  assert.equal(lostLine(s), "Rent 300 a month", "his other line, reworded: not the one it was made on");
  s = lose(); carryLines([s], doc(out), doc(L)); assert.equal(lostLine(s), null); assert.equal(s.hint, 1);
});
test("a long doc: every line in bold, or a word replaced in all of them, and each is still itself, soon enough", () => {
  const L = Array.from({ length: 900 }, (_, i) => `Paragraph ${i} says what the lamps in room ${i * 7 % 90} cost, and who pays for the lamps there before summer comes. ${"More about it. ".repeat(i % 9)}`.trim());
  const was = doc(L), all = L.map((_, i) => i);
  const t0 = process.cpuUsage().user;
  for (const [what, now] of [["bold", L.map((t) => `**${t}**`)], ["replaced", L.map((t) => t.replaceAll("lamps", "lights"))], ["one put in above, all replaced", ["New", ...L.map((t) => t.replaceAll("lamps", "lights"))]]]) {
    const to = linesTo(was, doc(now)), by = now.length - L.length;
    assert.deepEqual(all.filter((i) => to(i) !== i + by), [], what);
  }
  const ms = (process.cpuUsage().user - t0) / 1000;
  if (process.env.SHOW) console.log("a long doc", Math.round(ms), "ms");
  assert.ok(ms < 3000, `${ms} ms`);
});

test("a paragraph put over a long list, lines that all read the same, a list joined or cut: a save is quick, whatever was there", () => {
  const W = "Rent for the shop in Leiden goes up this year and the lamps are paid by the owner".split(" "), R = rng(7), line = (n) => Array.from({ length: n }, () => R.one(W)).join(" ");
  const many = (n, k) => Array.from({ length: n }, (_, i) => `${line(k)} ${i}`), para = (len) => { let s = line(12); while (s.length < len) s += ` ${line(12)}`; return s; }, few = (n) => Array.from({ length: n }, () => R.one(["To be agreed.", "Yes", "No"]));
  const short = many(800, 2), like = Array.from({ length: 6000 }, (_, i) => (i % 2 ? "To be agreed." : `Item ${i}`)), three = few(9000);
  for (const [what, was, now] of [
    ["800 short lines, one paragraph over them", short, [para(20000)]],
    ["as many joined into one", short, [short.join(" ")]],
    ["one cut into as many", [short.join(" ")], short],
    ["one of 3,000 that read the same moved", like, [...like.slice(0, 10), ...like.slice(12), like[10], like[11]]],
    ["9,000 of three kinds, turned about", three, [...three].reverse()],
    ["5,000 short ones, 300 long ones over them", many(5000, 3), many(300, 60)],
  ]) {
    const a = doc(was), b = doc(now), t0 = process.cpuUsage().user, to = linesTo(a, b);
    for (let i = 0; i < a.length; i++) to(i, { quote: "shop", before: "the ", after: " in" });
    const ms = (process.cpuUsage().user - t0) / 1000;
    if (process.env.SHOW) console.log(what, Math.round(ms), "ms");
    assert.ok(ms < 1500, `${what}: ${Math.round(ms)} ms`);
  }
});

test("an older server's suggestions (no line known) are found as before, by their words", () => {
  const L = ["Costs", "Rent 300 a month"], s = text(L, 1, "300", "400"), now = doc(["Costs", "New line", "Rent 300 a month, heating too"]);
  acceptInto(now, s);
  assert.equal(plainOf(now[2]), "Rent 400 a month, heating too");
});

function rng(seed) { let h = seed | 0; const n = () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; return { n: (k) => Math.floor(n() * k), one: (l) => l[Math.floor(n() * l.length)], p: (x) => n() < x }; }

// One order. usual: one thing to a save. -> [{what, went: right | same (a line that reads just as its own) | back (its line taken
// out, and one that reads just as it did put in later) | waits | either
// (two things in one save that no text tells apart) | WRONG}]
export function order(seed, { usual = false } = {}) {
  const R = rng(seed * 104729), log = [], out = [];
  let uid = 0;
  const words = () => { const city = R.one(["Leiden", "Gouda", "Delft"]), n = R.one([300, 450, "1.250", 7]); return R.one([`Rent ${city} ${n} a month`, `${n} ${city}`, `The shop in ${city} costs ${n} euro.`, `Ask Femke about ${city}.`, `Rent ${n} a month without heating`, `Rent ${n} a month`, "To be agreed."]); };
  // (h: a heading; in every other order there are some)
  const list = R.p(0.5), heads = R.p(0.5), mk = (t) => (t == null && heads && R.p(0.3) ? { id: ++uid, t: R.p(0.1) ? "Costs" : `Shop ${uid}`, h: true } : { id: ++uid, t: t ?? words() });
  const read = (l) => parseDoc(l.map((x) => (x.h ? `## ${x.t}` : list ? `- ${x.t}` : x.t)).join(list && !heads ? "\n" : "\n\n") + "\n"), all = (l) => l.map((x) => (x.h ? "## " : "") + x.t).join("\n");
  // (the heading a line stands under)
  const under = (l, id) => { let h = null; for (const x of l) { if (x.id === id) return h; if (x.h) h = x.id; } return h; };
  let L = Array.from({ length: 4 + R.n(6) }, () => mk()), at = read(L), before = null;
  const sgs = [];
  for (let k = 0, n = 1 + R.n(3); k < n; k++) {
    const i = R.n(L.length - 1), l = L[i], kind = R.one(["text", "text", "text", "del", "add", "group"]), own = kind === "group" ? [l.id, L[i + 1].id] : [l.id];
    if (sgs.some((x) => x.own.some((d) => own.includes(d)))) continue;
    const change = (q) => { const w = R.one([...L[q].t.matchAll(/[\p{L}\d.]+/gu)])[0].replace(/\.$/, ""); return text(L.map((x) => x.t), q, w, /\d/.test(w) ? `${900 + k}` : `new${k}`); };
    const s = kind === "text" ? change(i) : kind === "del" ? { kind, key: blockKey(at[i]), blockText: l.t, hint: i } : kind === "add" ? { kind, after: { key: blockKey(at[i]), text: l.t, hint: i }, markdown: list ? `- Added ${k}` : `Added ${k}` } : { kind, parts: [change(i), change(i + 1)] };
    sgs.push({ s: { ...s, id: `s${k}` }, own, kind, was: own.map((d) => L.find((x) => x.id === d).t), last: new Map(), either: new Set() });
    log.push(`${kind} on ${i} "${l.t}"`);
  }
  const save = (l, by) => { const next = read(l); by(at, next); at = next; };
  for (let n = usual ? 2 + R.n(6) : 1 + R.n(4); n > 0; n--) {
    const L0 = L.map((x) => ({ ...x }));
    // (the save before taken back)
    if (before && R.p(0.12)) L = before;
    else for (let m = usual ? 1 : 1 + R.n(2); m > 0; m--) {
      const k = R.one(["in", "in", "out", "move", "swap", "word", "word", "own", ...(usual ? [] : ["anew"]), ...(heads ? ["section", "section"] : [])]), i = R.n(L.length), L1 = L.map((x) => ({ ...x }));
      if (k === "in") L.splice(i, 0, mk(R.p(usual ? 0.03 : 0.2) && !L[i].h ? L[i].t : undefined));
      else if (k === "out") { if (L.length > 3) L.splice(i, 1); }
      else if (k === "move") { const [x] = L.splice(i, 1); L.splice(R.n(L.length + 1), 0, x); }
      else if (k === "section") {
        // (one moved with what is under it, to where another begins)
        const hs = L.flatMap((x, q) => (x.h ? [q] : []));
        if (hs.length > 1) { const x = R.n(hs.length), part = L.splice(hs[x], (hs[x + 1] ?? L.length) - hs[x]), to = L.flatMap((y, q) => (y.h ? [q] : [])); L.splice(R.one([...to, L.length]), 0, ...part); }
      } else if (k === "swap") { if (i + 1 < L.length) [L[i], L[i + 1]] = [L[i + 1], L[i]]; }
      else {
        const l = (k === "own" && L.find((x) => x.id === R.one(R.one(sgs).own))) || L[i], w = l.t.split(" ");
        if (k === "anew") l.t = R.one(["Rent for May", `Moved to page ${R.n(9)}`, words()]);
        else if (R.p(0.4)) l.t = R.p(0.5) ? `${l.t} net` : `New ${l.t}`;
        else { w[R.n(w.length)] = `h${n}`; l.t = w.join(" "); }
      }
      if (all(L) === all(L1)) L = L1;          // (two that read the same swapped: nothing happened)
    }
    if (all(L) === all(L0)) { L = L0; continue; }
    // what no text tells: in this one save its line changed, moved or went, and another reads as it did or stands where it stood
    const ids = new Set(L0.map((x) => x.id)), then = (id) => L0.find((x) => x.id === id)?.t, where = (l, id) => l.findIndex((x) => x.id === id);
    for (const g of sgs) for (const id of g.own) {
      const o = L.find((x) => x.id === id), w0 = then(id), like = L.filter((x) => x.t === w0), more = like.some((x) => then(x.id) !== w0);
      // (its line reworded or gone, and in the next save one put in that reads as it did: an Undo makes the same texts)
      for (const x of L) if (!ids.has(x.id) && x.t === g.just?.get(id)) g.either.add(x.id);
      if (w0 != null && !o) g.last.set(id, w0);
      if (w0 == null || (o && o.t === w0)) continue;
      for (const x of L) if (x.id !== id && ((more && like.includes(x)) || (x.t !== then(x.id) && o && alike(x.t, w0) >= alike(o.t, w0)) || (!ids.has(x.id) && !o) || (o && x.t === w0 && (where(L, x.id) < where(L, id)) !== (where(L0, x.id) < where(L0, id))))) g.either.add(x.id);
      // (another one written anew, more like its line than like what it was)
      if (!o) for (const x of L) if (ids.has(x.id) && alike(x.t, w0) > alike(x.t, then(x.id))) g.either.add(x.id);
    }
    // (its line moved, and one that reads the same, or did, stands where it stood)
    const next = (l, id) => { const i = where(l, id); return [l[i - 1]?.id ?? 0, l[i + 1]?.id ?? 0]; };
    for (const g of sgs) for (const id of g.own) if (then(id) != null && where(L, id) >= 0) { const was = next(L0, id), stood = (x) => next(L, x).some((y, k) => y === was[k]); if (!stood(id)) for (const x of L) if (x.id !== id && [x.t, then(x.id)].includes(then(id)) && stood(x.id)) g.either.add(x.id); }
    for (const g of sgs) g.just = new Map(g.own.flatMap((id) => { const w = then(id); return w != null && L.find((x) => x.id === id)?.t !== w ? [[id, w]] : []; }));
    before = L0;
    save(L, (a, b) => { const l = sgs.map((g) => g.s); knowLines(l, a); carryLines(l, a, b); });
    log.push(`saved: ${L.map((x) => (x.h ? "## " : "") + x.t).join(" | ")}`);
  }
  knowLines(sgs.map((g) => g.s), at);
  for (const g of sgs) {
    // each on the doc as the person left it
    const blocks = read(L), a = L.map((x) => x.t);
    let went = "waits", b = null;
    try { acceptInto(blocks, structuredClone(g.s)); b = blocks.map(plainOf); } catch {}
    if (b) {
      const says = (x) => (!x ? "WRONG" : g.own.includes(x.id) ? "right" : g.own.some((d) => L.find((y) => y.id === d)?.t === x.t && under(L, d) === under(L, x.id)) ? "same" : g.either.has(x.id) || L.some((y) => g.either.has(y.id) && y.t === x.t) ? "either" : g.own.some((d, k) => g.last.has(d) && [g.last.get(d), g.was[k]].includes(x.t)) && L.filter((y) => y.t === x.t).length === 1 ? "back" : "WRONG");
      let i = a.findIndex((x, q) => x !== b[q]), at1 = [];
      if (i < 0) i = Math.min(a.length, b.length);
      if (g.kind === "del") { while (i > 0 && a[i - 1] === a[i] && says(L[i]) !== "right") i--; at1 = b.length === a.length - 1 ? [L[i]] : [null]; }
      else if (g.kind === "add") at1 = b.length === a.length + 1 ? [L[b.findIndex((x) => x.startsWith("Added")) - 1]] : [null];
      else at1 = b.length === a.length ? L.filter((_, q) => a[q] !== b[q]) : [null];
      const v = at1.map(says);
      went = v.length === 0 ? "right" : ["WRONG", "either", "back", "same"].find((x) => v.includes(x)) || "right";
      if (went === "WRONG") log.push(`${g.kind}: ${b.join(" | ")}`);
    }
    out.push({ what: g.kind, went, asIs: went === "waits" && g.own.every((d, q) => L.find((x) => x.id === d)?.t === g.was[q]), log });
  }
  return out;
}

for (const usual of [false, true]) {
  test(`random orders, ${usual ? "one thing to a save" : "two things to a save"} (fixed seed): every suggestion is on its own line or waits`, () => {
    const n = Number(process.env.FULL) > 1 ? Number(process.env.FULL) : process.env.FULL ? 10000 : 300, count = {}, bad = [];
    let asIs = 0, all = 0;
    for (let seed = 1; seed <= n; seed++) for (const r of order(seed + (usual ? 50000 : 0) + Number(process.env.FROM || 0), { usual })) { all++; count[r.went] = (count[r.went] || 0) + 1; if (r.asIs) asIs++; if (r.went === "WRONG") bad.push([seed, r.what, r.went, ...r.log].join("\n  ")); }
    if (process.env.SHOW) console.log(usual ? "usual" : "hard", all, JSON.stringify(count), "waits on a line as it was", asIs, "\n" + bad.slice(0, Number(process.env.SHOW)).join("\n"));
    assert.deepEqual(bad.slice(0, 3), []);
    assert.ok(count.right > all * (usual ? 0.6 : 0.5), `most go in: ${JSON.stringify(count)}`);
    assert.ok(!usual || (count.either || 0) <= 1 + all * 0.001, JSON.stringify(count));
    assert.ok(asIs <= all * (usual ? 0.03 : 0.04), `${asIs} of ${all} wait though their line is as it was`);
  });
}
