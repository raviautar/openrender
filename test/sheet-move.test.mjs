// Rows and columns that move, groups that fold, and the undo of both, alone and after other people's changes
// (viewer/sheet-ops.js). The cases by hand first, then random histories where every row and column carries a name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, shiftSteps, emptyBook, emptySheet, foldedLines, normalizeSheet, SheetOpError } from "../viewer/sheet-ops.js";
import { sheetText } from "../lib/sheet-text.mjs";
import { groupsFrom } from "../lib/xlsx-groups.mjs";
import { addr, parseAddr } from "../viewer/sheet-formula.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { xlsx, readXlsx } from "../lib/xlsx.mjs";

const clone = (x) => JSON.parse(JSON.stringify(x));
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const tidy = (m) => { const x = clone(m); for (const S of Object.values(x.sheets)) { delete S.mine; for (const k of ["cols", "rows"]) for (const [a, v] of Object.entries(S[k])) if (!Object.keys(v).length) delete S[k][a]; } return sorted(x); };
// rows 1 to 8: a header, then a name in A and what else is given
function model(cells = {}, more = {}) {
  const S = { ...emptySheet(), ...more };
  for (let r = 0; r < 8; r++) S.cells["A" + (r + 1)] = { v: "r" + (r + 1) };
  for (const [a, v] of Object.entries(cells)) S.cells[a] = typeof v === "string" && v.startsWith("=") ? { f: v } : { v };
  return { book: { ...emptyBook(), sheets: [{ id: "s1", name: "Sheet1" }, { id: "s2", name: "Other" }], names: {} }, sheets: { s1: S, s2: emptySheet() } };
}
const colA = (m, n = 8) => Array.from({ length: n }, (_, i) => m.sheets.s1.cells["A" + (i + 1)]?.v ?? "").join(" ");
const move = (at, count, to, more = {}) => ({ op: "rows.move", at, count, to, ...more });

test("rows move in front of another, up or down, with their heights; the answer says where they are", () => {
  const m = model({}, { rows: { 2: { h: 50 }, 5: { h: 30 } } });
  const out = applySheetOps(m, [move(2, 2, 6)]);
  assert.equal(colA(m), "r1 r4 r5 r2 r3 r6 r7 r8");
  assert.deepEqual(m.sheets.s1.rows, { 4: { h: 50 }, 3: { h: 30 } });
  assert.deepEqual(out.results, [{ sheet: "s1", at: 4 }]);
  applySheetOps(m, [move(6, 1, 1)]);
  assert.equal(colA(m), "r6 r1 r4 r5 r2 r3 r7 r8");
  assert.deepEqual(applySheetOps(m, [move(3, 2, 4)]).results, [{ sheet: "s1", at: 3 }]);
  assert.throws(() => applySheetOps(m, [move(0, 1, 3)]), SheetOpError);
});

test("a formula keeps reading the cells it read; a range keeps its place while rows change places in it", () => {
  const cells = { B1: "=A3", B2: "=SUM(A2:A5)", B8: "=SUM(A2:A3)", C1: "=A$4+$A4", C2: "=SUM(A:A)", C3: "=SUM(3:3)" };
  const f = (m) => Object.fromEntries(Object.entries(m.sheets.s1.cells).filter(([, c]) => c.f).map(([a, c]) => [a, c.f]));
  let m = model(cells);
  applySheetOps(m, [move(3, 1, 5)]);          // r3 goes behind r4, all in A2:A5
  assert.deepEqual(f(m), { B1: "=A4", B2: "=SUM(A2:A5)", B8: "=SUM(A2:A2)", C1: "=A$3+$A3", C2: "=SUM(A:A)", C4: "=SUM(4:4)" });
  m = model(cells);
  applySheetOps(m, [move(2, 2, 9)]);          // A2:A3 go along together, A2:A5 keeps what stayed
  assert.deepEqual(f(m), { B1: "=A8", B7: "=SUM(A2:A3)", B6: "=SUM(A7:A8)", C1: "=A$2+$A2", C7: "=SUM(A:A)", C8: "=SUM(8:8)" });
  m = model(cells);
  applySheetOps(m, [move(8, 1, 4)]);          // a row that lands among them is summed too
  assert.equal(m.sheets.s1.cells.B2.f, "=SUM(A2:A6)");
  // from another sheet, and in a name
  m = model();
  applySheetOps(m, [{ op: "cells.set", sheet: "s2", at: "A1", values: [["=Sheet1!A3"]] }, { op: "name.set", name: "Two", ref: "Sheet1!A2:A3" }, move(2, 2, 7, { sheet: "s1" })]);
  assert.equal(m.sheets.s2.cells.A1.f, "=Sheet1!A6");
  assert.equal(m.book.names.Two, "Sheet1!\$A\$5:\$A\$6");
});

test("columns move with their widths, a table's filters and the views of it", () => {
  const m = model({ B1: "b", C1: "c", D1: "d" }, { cols: { B: { w: 200 } }, tables: [{ id: "t1", range: "A1:C8", header: true, filters: { 1: { values: ["x"] } } }] });
  applySheetOps(m, [{ op: "view.add", id: "v1", name: "Mine", table: "t1", filters: [{ col: "C", test: "gt", value: 3 }], sort: [{ col: "B", desc: true }] }, { op: "cols.move", at: "B", to: "A" }]);
  const S = m.sheets.s1;
  assert.deepEqual([S.cells.A1.v, S.cells.B1.v, S.cols.A.w], ["b", "r1", 200]);
  assert.deepEqual(S.tables[0], { id: "t1", range: "A1:C8", header: true, filters: { 0: { values: ["x"] } } });
  assert.deepEqual(S.views[0].tables.t1, { filters: { C: { op: "gt", value: 3 } }, sort: [{ col: "A", desc: true }] });
  // a column that leaves the table: no filter on it any more
  applySheetOps(m, [{ op: "cols.move", at: "A", to: "E" }]);
  assert.deepEqual([S.tables[0].range, S.tables[0].filters], ["A1:B8", {}]);
  assert.deepEqual(S.views[0].tables.t1.sort, [{ col: "D", desc: true }]);
});

test("merges, rules, locks, charts and the frozen line follow; what would tear is refused", () => {
  const m = model({}, {
    merges: ["B3:C4"], tables: [{ id: "t1", range: "E1:F4", header: true }], cf: [{ id: "f1", range: "A2:A5", rule: { kind: "gt", value: 1 } }], protectedRanges: ["A2:B3"],
    charts: [{ id: "c1", type: "bar", range: "A2:B3", at: "H3" }], frozen: { rows: 1, cols: 0 },
  });
  const S = m.sheets.s1;
  assert.throws(() => applySheetOps(m, [move(4, 1, 7)]), /split the merged cells B3:C4/);
  assert.throws(() => applySheetOps(m, [move(7, 1, 4)]), /split the merged cells B3:C4/);
  assert.throws(() => applySheetOps(m, [move(1, 1, 7)]), /from its header/);
  applySheetOps(m, [move(2, 1, 8)]);
  assert.deepEqual(S.cf.map((x) => [x.id, x.range]), [["f1", "A2:A4"], ["f1-2", "A7"]], "the rule goes with its cells");
  assert.deepEqual(S.protectedRanges, ["A2:B2", "A7:B7"]);
  assert.deepEqual([S.merges, S.charts[0].range, S.charts[0].at, S.tables[0].range], [["B2:C3"], "A2:B2", "H2", "E1:F3"]);
  // a row that lands above the line is frozen with it, one that leaves is not
  applySheetOps(m, [{ op: "freeze", rows: 2 }, move(8, 1, 2)]);
  assert.equal(S.frozen.rows, 3);
  applySheetOps(m, [move(2, 1, 9)]);
  assert.equal(S.frozen.rows, 2);
});

test("groups: one over another is a level deeper, ungroup takes a level off, closed ones hide their lines", () => {
  const m = model(), S = m.sheets.s1, on = (...ops) => applySheetOps(m, ops), all = () => S.groups.map((g) => g.range + (g.closed ? " closed" : ""));
  on({ op: "rows.group", at: 2, count: 5, id: "g1" }, { op: "rows.group", at: 3, count: 2, id: "g2" }, { op: "cols.group", at: "B", count: 2, id: "g3" });
  assert.deepEqual(all(), ["2:6", "3:4", "B:C"]);
  on({ op: "rows.fold", at: 4 });
  assert.deepEqual(S.groups.map((g) => [g.id, !!g.closed]), [["g1", false], ["g2", true], ["g3", false]]);
  assert.deepEqual([...foldedLines(S, "rows")], [2, 3]);
  assert.deepEqual([...foldedLines(S, "rows", { g1: true })].sort(), [1, 2, 3, 4, 5], "a reader folds for themselves");
  // the next fold at that line closes the one around it
  on({ op: "rows.fold", at: 4 });
  assert.deepEqual(all(), ["2:6 closed", "3:4 closed", "B:C"]);
  on({ op: "rows.fold", closed: false });
  on({ op: "rows.group", at: 7, count: 2, id: "g4" });
  assert.deepEqual(all(), ["2:8", "3:4", "B:C"], "one right below joins it, as in a spreadsheet");
  on({ op: "rows.ungroup", at: 3, count: 1 });
  assert.deepEqual(all(), ["2:8", "4:4", "B:C"]);
  // rows put in, taken out and moved
  on({ op: "rows.insert", at: 5, count: 2 }, { op: "rows.delete", at: 4 });
  assert.deepEqual(all(), ["2:9", "B:C"]);
  on(move(8, 3, 2));
  assert.deepEqual(all(), ["5:10", "B:C"], "rows that leave a group leave it");
  for (let i = 0; i < 6; i++) on({ op: "rows.group", at: 6 });
  assert.throws(() => on({ op: "rows.group", at: 6 }), /seven levels/);
  assert.throws(() => on({ op: "rows.fold", group: "nope" }), /no group "nope"/);
  // the file holds them
  assert.deepEqual(normalizeSheet(JSON.parse(sheetText(S))).groups, S.groups);
  assert.deepEqual(normalizeSheet({ groups: [{ id: "x", range: "A1:B2" }, { id: "y", range: "2:3" }, null] }).groups, [{ id: "y", range: "2:3" }]);
});

// ---------- random histories

function randomness(seed) { let s = seed >>> 0; const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; return { next, int: (a, b) => a + Math.floor(next() * (b - a + 1)), pick: (l) => l[Math.floor(next() * l.length)] }; }
const N = 14, W = 8;
// Every cell holds its own name ("r4c2"), and the other sheet reads a good many of them, each beside the name it reads.
function field(R) {
  const m = model(), S = m.sheets.s1, T = m.sheets.s2;
  S.cells = {};
  for (let r = 0; r < N; r++) for (let c = 0; c < W; c++) S.cells[addr(r, c)] = { v: `r${r}c${c}` };
  for (let i = 0; i < 12; i++) { const r = R.int(0, N - 1), c = R.int(0, W - 1); T.cells["A" + (i + 1)] = { v: `r${r}c${c}` }; T.cells["B" + (i + 1)] = { f: `=Sheet1!${addr(r, c)}` }; }
  if (R.next() < 0.5) S.tables = [{ id: "t1", range: "B3:E9", header: true, filters: { 1: { values: ["x"] }, 3: { op: "gt", value: 2 } } }];
  if (R.next() < 0.5) S.merges = ["F11:G12"];
  if (R.next() < 0.5) S.cf = [{ id: "f1", range: "A2:C6", rule: { kind: "gt", value: 1 } }];
  if (R.next() < 0.5) S.protectedRanges = ["B2:C4"];
  if (R.next() < 0.5) S.charts = [{ id: "c1", type: "bar", range: "A2:C6", at: "H4" }];
  if (R.next() < 0.5) S.groups = [{ id: "g1", range: "4:8" }, { id: "g2", range: "5:6", closed: true }, { id: "g3", range: "B:D" }];
  if (R.next() < 0.5) S.views = [{ id: "v1", name: "V", tables: { t1: { filters: { C: { values: ["a"] } }, sort: [{ col: "D" }] } } }];
  S.rows = { 5: { h: 40 }, 9: { hidden: true } };
  S.cols = { C: { w: 150 } };
  S.frozen = { rows: R.int(0, 3), cols: R.int(0, 2) };
  return m;
}
const differs = (a, b, at = "") => (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b) ? [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => differs(a[k], b[k], `${at}.${k}`)) : a === b ? [] : [`${at}: ${JSON.stringify(a)} was ${JSON.stringify(b)}`]);
let made = 0;
function anyOp(R) {
  const rows = R.next() < 0.7, ax = rows ? "rows" : "cols", n = rows ? N : W, at = (i) => (rows ? i + 1 : String.fromCharCode(65 + i)), i = R.int(0, n - 2), count = R.int(1, Math.min(4, n - 1 - i));
  return R.pick([
    () => ({ op: ax + ".move", sheet: "s1", at: at(i), count, to: at(R.int(0, n - 1)) }), () => ({ op: ax + ".move", sheet: "s1", at: at(i), count, to: at(R.int(0, n - 1)) }),
    () => ({ op: ax + ".insert", sheet: "s1", at: at(i), count }), () => ({ op: ax + ".delete", sheet: "s1", at: at(i), count }),
    () => ({ op: ax + ".group", sheet: "s1", at: at(i), count, id: "n" + ++made }), () => ({ op: ax + ".ungroup", sheet: "s1", at: at(i), count }), () => ({ op: ax + ".fold", sheet: "s1", closed: R.next() < 0.5 }),
    () => ({ op: "cells.set", sheet: "s1", at: addr(R.int(0, N - 1), R.int(0, W - 1)), values: [["typed" + ++made]] }),
    () => ({ op: "sort", sheet: "s1", range: "A2:H7", by: [{ col: R.pick(["A", "C"]), desc: R.next() < 0.6 }] }),
    () => ({ op: ax + ".resize", sheet: "s1", at: at(i), size: R.int(20, 90) }),
  ])();
}
const tryOps = (m, ops) => { try { return applySheetOps(m, ops); } catch (e) { if (e instanceof SheetOpError) return null; throw e; } };
// where every name is: {name: "r,c"}; and what the other sheet's formulas read against the name beside each
const placesOf = (m) => { const out = new Map(); for (const [a, c] of Object.entries(m.sheets.s1.cells)) if (typeof c.v === "string") out.set(c.v, a); return out; };
function readsRight(m, why) {
  for (let i = 1; i <= 12; i++) {
    const f = m.sheets.s2.cells["B" + i]?.f, name = m.sheets.s2.cells["A" + i]?.v, at = placesOf(m).get(name);
    if (f && at && !f.includes("#REF!")) assert.equal(f, `=Sheet1!${at}`, `${why}: the formula for ${name}`);
  }
}

test("random changes, undone and done again: the sheet is what it was each time", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const R = randomness(seed), m = field(R), states = [tidy(m)], undo = [], log = [];
    for (let i = 0; i < 5; i++) { const ops = Array.from({ length: R.int(1, 3) }, () => anyOp(R)), out = tryOps(m, ops); if (!out) continue; log.push(ops); undo.push(out.undo); states.push(tidy(m)); }
    const redo = [];
    const eq = (a, b, why) => { if (JSON.stringify(a) !== JSON.stringify(b)) assert.fail(`${why}\n${differs(a, b).slice(0, 6).join("\n")}`); };
    while (undo.length) { const was = states[undo.length - 1]; redo.push([applySheetOps(m, clone(undo.pop())).undo, states[undo.length + 1]]); eq(tidy(m), was, `seed ${seed}: ${JSON.stringify(log)}`); }
    while (redo.length) { const [ops, then] = redo.pop(); applySheetOps(m, clone(ops)); eq(tidy(m), then, `seed ${seed}, again: ${JSON.stringify(log)}`); }
  }
});

test("my rows and columns undone after someone else's: none of their cells go, none of mine stay, formulas read the same cells", () => {
  const structural = (R) => { for (;;) { const o = anyOp(R); if (/\.(move|insert|delete)$/.test(o.op)) return o; } };
  for (let seed = 1; seed <= 800; seed++) {
    const R = randomness(seed * 7919), m = field(R), mine = [], log = [];
    m.sheets.s1.cells.T41 = { v: "end" };
    const start = placesOf(m), put = { rows: 0, cols: 0 };
    for (let i = 0; i < R.int(1, 3); i++) { const op = structural(R), out = tryOps(m, [op]); if (out) { mine.push({ undo: out.undo }); log.push(op); } }
    const before = new Set(placesOf(m).keys()), theirs = [], gone = new Set();
    for (let i = 0; i < R.int(1, 3); i++) {
      const op = R.next() < 0.75 ? structural(R) : { op: "cells.set", sheet: "s1", at: addr(R.int(0, N - 1), R.int(0, W - 1)), values: [["theirs" + i]] }, was = placesOf(m), out = tryOps(m, [op]);
      if (!out) continue;
      theirs.push(op);
      const ax = op.op.slice(0, 4);
      if (op.op.endsWith(".insert")) put[ax] += op.count; else if (op.op.endsWith(".delete")) put[ax] = NaN;
      const now = placesOf(m);
      for (const k of was.keys()) if (!now.has(k)) gone.add(k);
      for (const s of out.changed.shifts) shiftSteps(m, mine, s);
    }
    const kept = [...placesOf(m).keys()].filter((k) => k.startsWith("theirs")), why = `seed ${seed}: mine ${JSON.stringify(log)} theirs ${JSON.stringify(theirs)}`;
    let refused = false;
    for (const s of mine.reverse()) if (s.undo.length && !tryOps(m, clone(s.undo))) { refused = true; break; }
    const end = placesOf(m);
    for (const k of kept) assert.ok(end.has(k), `${why}: ${k} is gone`);
    if (refused) continue;
    for (const k of start.keys()) if (!gone.has(k) && before.has(k)) assert.ok(end.has(k), `${why}: ${k} is gone`);
    readsRight(m, why);
    // the rows and columns there are now: the ones there were, and theirs
    const last = parseAddr(end.get("end"));
    if (!Number.isNaN(put.rows)) assert.equal(last.r, 40 + put.rows, `${why}: rows`);
    if (!Number.isNaN(put.cols)) assert.equal(last.c, 19 + put.cols, `${why}: columns`);
  }
});

// ---------- to .xlsx and back

test("groups go out to .xlsx, closed ones too, and come back; rows hidden by hand stay so", () => {
  const m = model({}, { rows: { 8: { hidden: true } }, groups: [{ id: "a", range: "2:6" }, { id: "b", range: "3:4", closed: true }, { id: "c", range: "B:D", closed: true }, { id: "d", range: "10:12" }] });
  const read = readXlsx(xlsx(m)), back = read.sheets[read.book.sheets[0].id];
  assert.deepEqual(back.groups.map((g) => [g.range, !!g.closed]), [["2:6", false], ["10:12", false], ["3:4", true], ["B:D", true]]);
  assert.deepEqual([back.rows, back.cols], [{ 8: { hidden: true } }, {}]);
  // one right behind the other, one of them closed
  for (const groups of [["2:3", "4:6 closed"], ["2:3 closed", "4:6"], ["2:3 closed", "4:6 closed"], ["2:7", "3:4", "5:6 closed"]]) {
    const r = readXlsx(xlsx(model({}, { groups: groups.map((g, i) => ({ id: `g${i}`, range: g.split(" ")[0], ...(/closed/.test(g) ? { closed: true } : {}) })) })));
    assert.deepEqual(r.sheets[r.book.sheets[0].id].groups.map((g) => g.range + (g.closed ? " closed" : "")), groups);
  }
  // Excel's own way: the line after a group says it is closed
  const lines = new Map([[1, { level: 1, hidden: true }], [2, { level: 2, hidden: true }], [3, { level: 1, hidden: true, mark: true }], [4, { level: 0, mark: true }]]);
  assert.deepEqual(groupsFrom(lines, "rows", false).map((g) => [g.range, !!g.closed]), [["2:4", true], ["3:3", true]]);
});

test("a closed group's rows count as hidden by hand: SUBTOTAL(109) leaves them out, SUBTOTAL(9) does not", () => {
  const m = model({ B2: 1, B3: 2, B4: 4, C1: "=SUBTOTAL(109,B2:B4)", D1: "=SUBTOTAL(9,B2:B4)" }), engine = createEngine(m), at = (a) => { const p = parseAddr(a); return engine.value("s1", p.r, p.c); };
  assert.deepEqual([at("C1"), at("D1")], [7, 7]);
  applySheetOps(m, [{ op: "rows.group", at: 3, count: 2 }, { op: "rows.fold", at: 3 }]);
  engine.relaid();
  assert.deepEqual([at("C1"), at("D1")], [1, 7]);
});

test("groups made, moved and closed every which way go out to .xlsx and come back, with the rows they hide and the formulas", () => {
  const say = (S) => (S.groups || []).map((g) => g.range + (g.closed ? " closed" : "")).sort();
  let closed = 0;
  for (let seed = 1; seed <= 150; seed++) {
    const R = randomness(seed), int = (a, b) => a + Math.floor(R.next() * (b - a + 1)), m = model({ B2: 2, B3: 3, C9: "=SUM(B2:B4)", D12: "=SORT(B2:B3)", C14: "=SUM(D12#)", E2: "=LET(x,B2:B3,x*2)" });
    for (let k = 0; k < 14; k++) {
      const ax = R.next() < 0.6 ? "rows" : "cols", at = (i) => (ax === "rows" ? i + 1 : "ABCDEFGHIJKLMNOP"[i]), i = int(1, 9), count = int(1, 4);
      const op = [{ op: ax + ".group", at: at(i), count }, { op: ax + ".group", at: at(i), count: count + 2 }, { op: ax + ".fold", at: at(i), closed: R.next() < 0.7 }, { op: ax + ".move", at: at(i), count, to: at(int(1, 13)) }, { op: ax + ".insert", at: at(i), count }, { op: ax + ".ungroup", at: at(i), count }][int(0, 5)];
      try { applySheetOps(m, [op]); } catch (e) { if (!(e instanceof SheetOpError)) throw e; }
    }
    const e = createEngine(m), read = readXlsx(xlsx(m, { value: e.value, engine: e })), S = m.sheets.s1, back = read.sheets[read.book.sheets[0].id], e2 = createEngine(read);
    // what a file can't say: which of the groups that start on a line are closed, and where one ends when another, as open
    // or closed, is right behind it
    const starts = (S.groups || []).map((g) => g.range.split(":")[0]), line = (x) => (/\d/.test(x) ? Number(x) : x.charCodeAt(0));
    if (new Set(starts).size === starts.length && !S.groups?.some((g) => starts.some((x) => /\d/.test(x) === /\d/.test(g.range) && line(x) === line(g.range.split(":")[1]) + 1))) { assert.deepEqual(say(back), say(S), `seed ${seed}`); closed += say(S).filter((g) => /closed/.test(g)).length; }
    for (const ax of ["rows", "cols"]) assert.deepEqual([...foldedLines(back, ax)].sort(), [...foldedLines(S, ax)].sort(), `seed ${seed}: what ${ax} are folded`);
    assert.deepEqual(Object.fromEntries(Object.entries(back.cells).map(([a, c]) => [a, c.f ?? c.v]).sort()), Object.fromEntries(Object.entries(S.cells).map(([a, c]) => [a, c.f ?? c.v]).sort()), `seed ${seed}`);
    for (const [a, c] of Object.entries(S.cells)) if (c.f) { const p = parseAddr(a); assert.equal(e2.show(read.book.sheets[0].id, p.r, p.c).text, e.show("s1", p.r, p.c).text, `seed ${seed}: ${a}`); }
  }
  assert.ok(closed > 20, `${closed} closed groups`);
});
