// An edit made on a sheet whose rows and columns someone else moved, put in, took out or sorted meanwhile, for the ops that
// name rows one by one, move them, look in a range or fill from elsewhere (viewer/sheet-follow.js). Every row and column
// carries a name of its own here, kept by plain list splicing; an edit has to change the same cells by those names.
//   SEEDS=5000 FROM=1 node --test test/sheet-follow-moves.test.mjs
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, shiftSteps } from "../viewer/sheet-ops.js";
import { addr, parseAddr, colName } from "../viewer/sheet-formula.js";
import { followOps, othersSince, shiftsOf, Lost } from "../viewer/sheet-follow.js";
import { openSheet, net, type, sleep, until, fire } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

after(() => setTimeout(() => process.exit(), 50));
const SEEDS = Number(process.env.SEEDS) || 1500, FROM = Number(process.env.FROM) || 1;
const clone = (v) => JSON.parse(JSON.stringify(v));
function chance(seed) { let a = seed * 2654435761 >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const R0 = 9, C0 = 6;
function start() {
  const cells = {}, ids = { rows: Array.from({ length: 40 }, (_, i) => `r${i}`), cols: Array.from({ length: 20 }, (_, i) => `c${i}`), n: 0 };
  for (let r = 0; r < R0; r++) for (let c = 0; c < C0; c++) cells[addr(r, c)] = { v: `v${r}${c}` };
  return { m: { book: { v: 1, sheets: [{ id: "s1", name: "Sheet1" }], names: {} }, sheets: { s1: { cells, rows: {}, cols: {}, merges: [], tables: [], charts: [], cf: [], protectedRanges: [] } } }, ids };
}
// The names after a move, by splicing. who: whose new rows these are.
function named(ids, moves, who) {
  const out = { rows: [...ids.rows], cols: [...ids.cols], n: ids.n };
  for (const m of moves) {
    if (!m.axis) continue;
    const l = out[m.axis];
    if (m.to != null) { const got = l.splice(m.at, m.count); l.splice(m.to <= m.at ? m.to : m.to - m.count, 0, ...got); }
    else if (m.count < 0) l.splice(m.at, -m.count);
    else l.splice(m.at, 0, ...Array.from({ length: m.count }, () => `${who}${out.n++}`));
  }
  return out;
}
const run = ({ m, ids }, ops, who) => { const n = clone(m), r = applySheetOps(n, clone(ops), {}); return { m: n, ids: named(ids, r.changed.moves, who), moves: r.changed.moves, undo: r.undo, results: r.results }; };
const byName = ({ m, ids }) => Object.fromEntries(Object.entries(m.sheets.s1.cells).filter(([, c]) => Object.keys(c).length).map(([a, c]) => { const p = parseAddr(a); return [`${ids.rows[p.r]} ${ids.cols[p.c]}`, c]; }));
function did(a, b) { const x = byName(a), y = byName(b), out = {}; for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (JSON.stringify(x[k]) !== JSON.stringify(y[k])) out[k] = y[k] ?? null; return out; }

function makers(R) {
  const int = (n) => Math.floor(R() * n), pick = (l) => l[int(l.length)], some = (n) => { const l = Array.from({ length: R0 }, (_, i) => i + 1), out = []; while (out.length < n) out.push(l.splice(int(l.length), 1)[0]); return out; };
  const line = (axis, i) => (axis === "rows" ? i + 1 : colName(i));
  const shift = (sheet = {}) => {
    const axis = pick(["rows", "rows", "cols"]), N = axis === "rows" ? R0 : C0, at = int(N - 1), k = int(4), count = 1 + int(2);
    return k === 0 ? { op: `${axis}.insert`, ...sheet, at: line(axis, at), count } : k === 1 ? { op: `${axis}.delete`, ...sheet, at: line(axis, at), count: 1 } : { op: `${axis}.move`, ...sheet, at: line(axis, at), count, to: line(axis, int(N + 1)) };
  };
  const s = { sheet: "s1" };
  const own = () => {
    const c = int(C0 - 2), n = 1 + int(3), rows = some(n), r = int(R0 - 3);
    return pick([
      () => [{ op: "cells.set", ...s, at: addr(rows[0] - 1, c), values: rows.map((_, i) => [`x${i}`, `y${i}`]), rows }],
      () => [{ op: "cells.set", ...s, at: addr(r, c), values: Array.from({ length: n }, (_, i) => [`x${i}`, `y${i}`]) }],
      () => { const l = some(4); return [{ op: "cells.fill", ...s, from: `${colName(c)}1:${colName(c)}2`, to: `${colName(c)}1:${colName(c)}4`, fromRows: l.slice(0, 2), toRows: l.slice(2) }]; },
      () => { const l = some(4); return [{ op: "cells.copy", ...s, from: `${colName(c)}1:${colName(c + 1)}${R0}`, to: addr(0, int(C0 - 1)), fromRows: l.slice(0, 2), toRows: l.slice(2) }]; },
      () => [{ op: "cells.copy", ...s, from: `${colName(c)}${r + 1}:${colName(c + 1)}${r + 2}`, to: addr(int(R0 - 2), int(C0 - 1)) }],
      () => [{ op: "cells.replace", ...s, find: "v", replace: "w", range: pick([`${colName(c)}${r + 1}:${colName(c + 1)}${r + 3}`, [`A${r + 1}:B${r + 1}`, `C${r + 2}:C${r + 3}`]]), ...(R() < 0.5 ? { skip: [r + 2] } : {}) }],
      () => [{ op: "cells.clear", ...s, range: `${colName(c)}${r + 1}:${colName(c + 1)}${r + n}` }],
      () => [shift(s), { op: "cells.set", ...s, at: addr(r, c), values: [["after"]] }],
      () => [{ op: "cells.set", ...s, at: addr(r, c), values: [["before"]] }, shift(s), { op: "cells.set", ...s, at: addr(int(R0 - 2), c), values: [["p", "q"]] }],
    ])();
  };
  return { int, pick, shift, own };
}

test("the same cells, whatever rows and columns someone else moved, put in or took out meanwhile; also for an undo", () => {
  let lost = 0, checked = 0;
  for (let seed = FROM; seed < FROM + SEEDS; seed++) {
    const R = chance(seed), { int, own, shift } = makers(R), back = R() < 0.35;
    let base = start(), ops = own();
    if (back) { const x = run(base, ops, "mine"); ops = x.undo; base = x; }
    const wanted = run(base, ops, "I");
    let now = { m: base.m, ids: { ...base.ids, n: 0 } };
    const moves = [];
    for (let i = 1 + int(3); i > 0; i--) { const x = run(now, [shift()], "they"); now = x; moves.push(...x.moves); }
    let sent;
    try {
      if (back) { const steps = [{ undo: clone(ops) }]; for (const m of moves) shiftSteps(now.m, steps, m); sent = steps[0].undo; }
      else sent = followOps(clone(ops), othersSince(moves.map((m, i) => ({ seq: i + 1, client: "they", ...clone(m) })), { seq: 0, by: ["me"] }), now.m.book).ops;
    } catch (e) { if (!(e instanceof Lost)) throw e; lost++; continue; }
    const why = `seed ${seed}${back ? " undo" : ""}: ${JSON.stringify({ ops, moves, sent })}`;
    let got;
    try { got = run({ m: now.m, ids: { ...now.ids, n: 0 } }, sent, "I"); } catch (e) { throw new Error(`${e.message} ${why}`); }
    // what went with their deletes can't take an edit
    const there = (k) => { const [r, c] = k.split(" "); return (now.ids.rows.includes(r) || r.startsWith("I")) && (now.ids.cols.includes(c) || c.startsWith("I")); };
    // an undo that puts their deleted row's neighbours back names its new rows the same way
    const want = Object.fromEntries(Object.entries(did(base, wanted)).filter(([k]) => there(k)));
    assert.deepEqual(did(now, got), want, why);
    checked++;
  }
  assert.ok(lost < checked / 3, `${lost} of ${checked + lost} could not be placed`);
});

test("rows named one by one follow a sort; so does what was typed in them", () => {
  for (let seed = FROM; seed < FROM + SEEDS / 3; seed++) {
    const R = chance(seed), int = (n) => Math.floor(R() * n), base = start();
    for (let r = 0; r < R0; r++) base.m.sheets.s1.cells[`A${r + 1}`] = { v: int(1000) + r / 100 };
    const key = (x) => { const S = x.m.sheets.s1.cells, name = (a) => { const p = parseAddr(a); return `${S[`A${p.r + 1}`]?.v} ${p.c}`; }; return Object.fromEntries(Object.entries(S).map(([a, c]) => [name(a), c])); };
    const diff = (a, b) => { const x = key(a), y = key(b); return Object.fromEntries(Object.keys({ ...x, ...y }).filter((k) => JSON.stringify(x[k]) !== JSON.stringify(y[k])).map((k) => [k, y[k] ?? null])); };
    const l = Array.from({ length: R0 }, (_, i) => i + 1).sort(() => R() - 0.5), ops = [
      [{ op: "cells.set", sheet: "s1", at: "B1", values: [["x", "=C2"], ["y", 3]], rows: l.slice(0, 2) }],
      [{ op: "cells.fill", sheet: "s1", from: "C1:C2", to: "C1:C4", fromRows: l.slice(0, 2), toRows: l.slice(2, 4) }],
      [{ op: "cells.copy", sheet: "s1", from: "B1:C9", to: "D1", fromRows: l.slice(0, 2), toRows: l.slice(2, 4) }],
    ][int(3)];
    const wanted = diff(base, run(base, ops)), x = run(base, [{ op: "sort", range: "A1:F9", by: [{ col: "A", desc: R() < 0.5 }] }]);
    const sent = followOps(clone(ops), x.moves, x.m.book).ops, plain = (d) => Object.fromEntries(Object.entries(d).map(([k, c]) => [k, c?.f ? { f: "=" } : c]));
    assert.deepEqual(plain(diff(x, run(x, sent))), plain(wanted), `seed ${seed} ${JSON.stringify({ ops, sent })}`);
  }
});

test("groups, views, ranges that fill and names follow; what has no place any more is said", () => {
  const book = { sheets: [{ id: "s1", name: "Sheet1" }] }, go = (op, ...moves) => followOps([{ sheet: "s1", ...op }], moves.map((m) => ({ sheet: "s1", ...m })), book).ops;
  const down = { axis: "rows", at: 0, count: 2 }, far = { axis: "rows", at: 2, count: 2, to: 8 }, right = { axis: "cols", at: 1, count: 1, to: 4 };
  assert.deepEqual(go({ op: "rows.group", at: 3, count: 2, id: "g1" }, down), [{ sheet: "s1", op: "rows.group", at: 5, count: 2, id: "g1" }]);
  assert.deepEqual(go({ op: "rows.group", at: 2, count: 2, id: "g1" }, far).map((o) => [o.at, o.count, o.id]), [[2, 1, "g1"], [7, 1, undefined]]);
  assert.deepEqual(go({ op: "rows.fold", at: 3, closed: true }, far)[0].at, 7);
  assert.deepEqual(go({ op: "view.add", name: "V", table: "t", filters: [{ col: "B", values: ["x"] }], sort: [{ col: "C" }, { col: "B" }] }, right)[0], { sheet: "s1", op: "view.add", name: "V", table: "t", filters: [{ col: "D", values: ["x"] }], sort: [{ col: "B" }, { col: "D" }] });
  assert.deepEqual(go({ op: "view.update", view: "v", tables: { t: { filters: { B: { values: ["x"] } } } } }, right)[0].tables, { t: { filters: { D: { values: ["x"] } } } });
  assert.equal(go({ op: "source.add", at: "B3", values: [["a"]] }, far, right)[0].at, "D7");
  assert.throws(() => go({ op: "source.add", at: "B3", values: [["a"]] }, { axis: "rows", at: 2, count: -1 }), Lost);
  assert.equal(go({ op: "name.set", name: "Tax", ref: "=LAMBDA(x, x*Sheet1!B3)" }, down)[0].ref.replace(/\s/g, ""), "=LAMBDA(x,x*Sheet1!B5)");
  assert.deepEqual(shiftsOf([{ op: "cols.move", sheet: "s1", at: "B", to: "E" }, { op: "rows.move", at: 3, count: 2, to: 4 }], book), [{ sheet: "s1", axis: "cols", at: 1, count: 1, to: 4 }]);
});

for (const heard of [true, false]) test(`an edit held back while rows go in above and move lands in its own row (${heard ? "heard" : "not heard"})`, async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["a"], ["b"], ["c"]] }]);
  try {
    net.gate = (url, o, go) => (o.method === "POST" ? new Response('{"error":"x"}', { status: 503 }) : go());
    type("B2", "mine");
    hooks.X.apply([{ op: "rows.move", at: 2, to: 4 }, { op: "cells.set", at: "C3", values: [["too"]] }]);
    await sleep(50);
    const e = await p.agent([{ op: "rows.insert", sheet: "s1", at: 1, count: 2 }, { op: "rows.move", sheet: "s1", at: 5, to: 3 }]);      // "", "", c, a, b
    if (heard) e.hear();
    net.gate = null; fire("online");
    await until(() => hooks.X.settled());
    await until(() => hooks.X.G.model.sheets.s1.cells.A3?.v === "c");
    const now = await p.cells(), row = Object.keys(now).find((k) => now[k] === "b").slice(1);
    assert.deepEqual([now[`B${row}`], now[`C${row}`], Object.keys(now).length], ["mine", "too", 5], JSON.stringify(now));
    await until(() => hooks.X.G.model.sheets.s1.cells[`C${row}`]?.v === "too");
  } finally { net.gate = null; await p.stop(); }
});
