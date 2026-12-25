// An edit made on a sheet whose rows someone else put in, took out or sorted meanwhile (viewer/sheet-follow.js): it
// changes the same cells of the same rows as it did where it was made. Seeded, every kind of edit against every mix.
//   SEEDS=5000 FROM=1 node --test test/sheet-follow.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { applySheetOps } from "../viewer/sheet-ops.js";
import { followOps, othersSince, sortSteps, rebase, shiftsOf, stillToSend, Lost } from "../viewer/sheet-follow.js";

const SEEDS = Number(process.env.SEEDS) || 600, FROM = Number(process.env.FROM) || 1;
const clone = (v) => JSON.parse(JSON.stringify(v));
function chance(seed) { let a = seed * 2654435761 >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function sheet(names) {
  const cells = {};
  names.forEach((k, i) => { cells[`A${i + 1}`] = { v: k }; for (const c of "BCD") cells[`${c}${i + 1}`] = { v: `${k}${c}` }; });
  return { book: { v: 1, sheets: [{ id: "s1", name: "Sheet1" }], names: {} }, sheets: { s1: { cells, rows: {}, cols: {}, merges: [], tables: [], charts: [], cf: [] } } };
}
// What differs between two states, by the row's name and the column.
const byName = (m) => { const S = m.sheets.s1.cells, at = new Map(Object.entries(S).filter(([a]) => /^A\d+$/.test(a)).map(([a, c]) => [a.slice(1), c.v])), out = {}; for (const [a, c] of Object.entries(S)) { const r = /\d+/.exec(a)[0]; if (at.has(r)) out[`${at.get(r)} ${a.replace(/\d+/, "")}`] = c; } return out; };
function did(before, after) {
  const a = byName(before), b = byName(after), out = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out[k] = b[k] ?? null;
  return out;
}
const run = (m, ops) => { const n = clone(m); const r = applySheetOps(n, clone(ops), {}); return { m: n, moves: r.changed.moves, undo: r.undo }; };

test("the same cells of the same rows, whatever someone else did to the rows meanwhile", () => {
  let lost = 0, checked = 0;
  for (let seed = FROM; seed < FROM + SEEDS; seed++) {
    const R = chance(seed), int = (n) => Math.floor(R() * n), pick = (l) => l[int(l.length)];
    const S = sheet(Array.from({ length: 8 }, (_, i) => `k${(i * 5) % 8}`));
    const theirs = (m) => {
      const n = 1 + int(8);
      return pick([() => [{ op: "rows.insert", at: n, count: 1 + int(3) }], () => [{ op: "rows.delete", at: n, count: 1 + int(2) }],
        () => [{ op: "sort", range: `A${1 + int(3)}:${pick(["D", "D", "F"])}${pick([8, 12, 5])}`, by: [{ col: "A", desc: R() < 0.5 }] }]])();
    };
    const r = 1 + int(8), h = 1 + int(3), c = pick(["B", "C"]);
    const range = `${c}${r}:${pick(["C", "D"])}${Math.min(8, r + h)}`;
    const mine = pick([
      () => [{ op: "cells.set", sheet: "s1", at: `${c}${r}`, values: Array.from({ length: h }, (_, i) => [`x${i}`, `y${i}`]) }],
      () => [{ op: "cells.put", sheet: "s1", cells: { [`B${r}`]: { v: "p" }, [`C${1 + int(8)}`]: { v: "q" }, [`D${1 + int(8)}`]: null } }],
      () => [{ op: "cells.clear", sheet: "s1", range }],
      () => [{ op: "cells.format", sheet: "s1", range, set: { b: true } }],
      () => [{ op: "rows.insert", sheet: "s1", at: r }, { op: "cells.set", sheet: "s1", at: `A${r}`, values: [["new", "n1"]] }],
      () => [{ op: "cells.set", sheet: "s1", at: `B${r}`, values: [["w"]] }, { op: "rows.delete", sheet: "s1", at: pick([1, 8].filter((x) => x !== r)) }, { op: "cells.set", sheet: "s1", at: `C${Math.min(7, r)}`, values: [["z"]] }],
    ])();
    const undoing = R() < 0.3;
    let base = S, own = mine;
    try {
      if (undoing) { const x = run(S, mine); base = x.m; own = x.undo; }
      const wanted = did(base, run(base, own).m);
      let now = base;
      const moves = [];
      for (let i = 1 + int(3); i > 0; i--) { const x = run(now, theirs()); now = x.m; moves.push(...x.moves); }
      const left = byName(now), before = byName(base), nameOf = (k) => k.split(" ")[0];
      let ops;
      if (undoing) { const steps = [{ undo: clone(own) }]; let on = moves; for (const m of on) if (m.order) sortSteps(steps, m, now.book); else steps.forEach((s) => { s.undo = followOps(s.undo, [m], now.book).ops; }); if (!steps.length) { lost++; continue; } ops = steps[0].undo; }
      else ops = followOps(clone(own), othersSince(moves.map((m, i) => ({ seq: i + 1, client: "they", ...m })), { seq: 0, by: ["me"] }), now.book).ops;
      const got = did(now, run(now, ops).m);
      // Rows they deleted can't take an edit, nor be deleted again.
      const names = new Set(Object.keys(left).map(nameOf)), was = new Set(Object.keys(before).map(nameOf));
      const want = Object.fromEntries(Object.entries(wanted).filter(([k]) => names.has(nameOf(k)) || !was.has(nameOf(k))));
      assert.deepEqual(got, want, `seed ${seed}: ${JSON.stringify({ own, moves, ops })}`);
      checked++;
    } catch (e) { if (e instanceof Lost) { lost++; continue; } if (e.name === "SheetOpError") throw new Error(`seed ${seed}: ${e.message} ${JSON.stringify(own)}`); throw e; }
  }
  assert.ok(lost < checked / 5, `${lost} of ${checked + lost} could not be placed`);
});

test("a sort from a page is done in the order the page gave it, with the rows someone put in meanwhile left where they are", () => {
  const S = sheet(["b", "c", "a"]), page = clone(S), r = applySheetOps(page, [{ op: "sort", sheet: "s1", range: "A1:D3", by: [{ col: "A" }] }], {}).results[0];
  const now = run(S, [{ op: "rows.insert", at: 2 }, { op: "cells.set", at: "A2", values: [["zz"]] }]);
  const { ops } = followOps([{ op: "sort", sheet: "s1", ...r }], now.moves, now.m.book);
  assert.deepEqual(["A1", "A2", "A3", "A4"].map((a) => run(now.m, ops).m.sheets.s1.cells[a].v), ["a", "zz", "b", "c"]);
  // Both sorted: the second is refused, and what its page typed after it goes to the rows it meant.
  const theirs = run(S, [{ op: "sort", range: "A1:D3", by: [{ col: "A", desc: true }] }]);
  const log = [{ seq: 1, client: "they", ...theirs.moves[0] }, { seq: 2, client: "me", mine: [{ sheet: "s1", at: 0, count: 3, c1: 0, c2: 3, order: r.order }], refused: true }];
  assert.throws(() => followOps([{ op: "sort", sheet: "s1", ...r }], [theirs.moves[0]], S.book), Lost);
  const typed = followOps([{ op: "cells.set", sheet: "s1", at: "B1", values: [["for a"]] }], othersSince(log, { seq: 0, by: ["me"] }), S.book).ops;
  assert.equal(typed[0].at, "B3");
});

test("what an earlier visit left is put where its rows are, an edit with no place is told, and the ones after it still are", () => {
  const S = sheet(["b", "c", "a"]), theirs = run(S, [{ op: "sort", range: "A1:D3", by: [{ col: "A" }] }]);
  const now = { seq: 1, run: "r", from: 0, book: S.book, moves: [{ seq: 1, client: "they", ...theirs.moves[0] }] };
  const on = { seq: 0, run: "r", by: ["old"] }, sort = { op: "sort", sheet: "s1", at: 0, c1: 0, c2: 3, order: [1, 0, 2] };
  const left = [{ id: "one111", ops: [sort, { op: "cells.set", sheet: "s1", at: "B1", values: [["for c"]] }], parts: [{ id: "p11111", n: 1 }, { id: "p22222", n: 1 }], on }, { id: "two222", ops: [{ op: "cells.set", sheet: "s1", at: "C3", values: [["for a"]] }], on }];
  rebase(left, now, "page");
  assert.equal(left[0].ops[0].op, "lost");
  assert.deepEqual(left[0].ops[0].ops, [sort]);
  assert.deepEqual(stillToSend(left).map(([o]) => o.at), ["B3", "C1"]);
  assert.deepEqual(left.map((b) => b.on.by), [["page"], ["page"]]);
});

test("what an earlier visit left for a row deleted since is told to the page: the server never hears of it", () => {
  const S = sheet(["b", "c", "a"]), theirs = run(S, [{ op: "rows.delete", at: 2 }]), gone = [];
  const left = [{ id: "one111", ops: [{ op: "cells.set", sheet: "s1", at: "B2", values: [["for c"], ["for a"]] }], on: { seq: 0, run: "r", by: ["old"] } }];
  rebase(left, { seq: 1, run: "r", from: 0, book: S.book, moves: [{ seq: 1, client: "they", ...theirs.moves[0] }] }, "page", gone);
  assert.deepEqual([gone, left[0].ops.map((o) => [o.at, o.values])], [["B2"], [["B2", [["for a"]]]]]);
});

// Both start from the same sheet; what I did goes in after theirs, as a page that sent its edits later. -> the sheet then.
function after(S, theirs, mine) {
  const t = run(S, theirs), page = clone(S), log = t.moves.map((m, i) => ({ seq: i + 1, client: "they", ...m }));
  let now = t.m, seq = log.length;
  for (const ops of mine) {
    const list = ops.map((o) => clone(o)), r = applySheetOps(page, clone(ops), {});
    const sent = list.map((o, i) => (o.op === "sort" ? { op: "sort", sheet: o.sheet, ...r.results[i] } : o));
    const at = followOps(sent, othersSince(log, { seq: 0, by: ["me"] }), now.book).ops, x = run(now, at);
    const asked = shiftsOf(sent, page.book);
    seq++;
    (x.moves.length ? x.moves : asked.length ? [{}] : []).forEach((m, i) => log.push({ seq, client: "me", ...m, mine: i ? [] : asked }));
    now = x.m;
  }
  return now;
}
const beside = (m, sid, text) => { const S = m.sheets[sid].cells, [a] = Object.entries(S).find(([, c]) => c.v === text || c.f === text) || []; return a && S[`A${/\d+/.exec(a)[0]}`]?.v; };
const SORT = { op: "sort", sheet: "s1", range: "A1:D3", by: [{ col: "A" }] }, ROW = { op: "rows.insert", sheet: "s1", at: 1 };

test("typed in a copy of a tab whose rows someone else moved before it was copied there: beside the row it was typed for", () => {
  const S = sheet(["b", "c", "a"]), copy = [{ op: "sheet.duplicate", sheet: "s1", id: "s2" }];
  for (const theirs of [[ROW], [{ ...SORT, range: "A1:H3" }], [ROW, { ...SORT, range: "A1:H4" }]]) {
    const m = after(S, theirs, [copy, [{ op: "cells.set", sheet: "s2", at: "F2", values: [["for c"]] }], [{ op: "rows.insert", sheet: "s2", at: 1 }], [{ op: "cells.set", sheet: "s2", at: "G4", values: [["for a"]] }]]);
    assert.deepEqual([beside(m, "s2", "for c"), beside(m, "s2", "for a")], ["c", "a"]);
  }
});

test("a tab deleted and put back by undo: what is typed in it then is where it was typed, whatever was moved in it before", () => {
  const S = sheet(["x"]);
  S.book.sheets.push({ id: "s2", name: "Two" });
  S.sheets.s2 = clone(sheet(["b", "c", "a"]).sheets.s1);
  const back = run(S, [{ op: "sheet.delete", sheet: "s2" }]).undo;
  const m = after(S, [{ ...ROW, sheet: "s2" }], [[{ op: "sheet.delete", sheet: "s2" }], back, [{ op: "cells.set", sheet: "s2", at: "F2", values: [["for c"]] }]]);
  assert.equal(beside(m, "s2", "for c"), "c");
  // the other way round: what I typed in the tab they put back has no place any more
  assert.throws(() => followOps([{ op: "cells.set", sheet: "s2", at: "F2", values: [["x"]] }], run(run(S, [{ op: "sheet.delete", sheet: "s2" }]).m, back).moves, S.book), Lost);
});

test("both gave a tab a name: a formula with mine goes on reading that tab", () => {
  const S = sheet(["b", "c", "a"]);
  S.book.sheets.push({ id: "s2", name: "Two" });
  S.sheets.s2 = { cells: {}, rows: {}, cols: {}, merges: [], tables: [], charts: [], cf: [] };
  const theirs = run(S, [{ op: "sheet.rename", sheet: "s1", name: "Rev" }]), mine = run(theirs.m, [{ op: "sheet.rename", sheet: "s1", name: "Sales" }]);
  const log = [{ seq: 1, client: "they", sheet: "s1", from: "Sheet1", to: "Rev" }, { seq: 2, client: "me", sheet: "s1", from: "Rev", to: "Sales", mine: [{ sheet: "s1", to: "Sales" }] }, { seq: 3, client: "they", sheet: "s1", axis: "rows", at: 0, count: 1 }];
  const { ops } = followOps([{ op: "cells.set", sheet: "s2", at: "A1", values: [["=Sales!A2"]] }], othersSince(log, { seq: 0, by: ["me"] }), mine.m.book);
  assert.equal(ops[0].values[0][0], "=Sales!A3");
});

test("rows a filter left out of a fill or a copy stay left out after a sort; a fill whose source lost a row is refused", () => {
  const S = sheet(["b", "c", "a", "d"]), theirs = run(S, [{ ...SORT, range: "A1:D4" }]).moves;       // a b c d
  const [f] = followOps([{ op: "cells.fill", sheet: "s1", from: "B1:B4", to: "B1:C4", skip: [2] }], theirs, S.book).ops;
  const [c] = followOps([{ op: "cells.copy", sheet: "s1", fromSheet: "s1", from: "A1:B4", to: "F1", skip: [3] }], theirs, S.book).ops;
  assert.deepEqual([f.skip, c.skip], [[3], [1]]);
  assert.throws(() => followOps([{ op: "cells.fill", sheet: "s1", from: "B1:B2", to: "B1:B4" }], run(S, [{ op: "rows.delete", at: 2 }]).moves, S.book), Lost);
});

test("two people typing under the same table: it grows as far as the longer of the two", () => {
  const S = run(sheet(["b", "c", "a"]), [{ op: "table.add", id: "t1", range: "A1:D3" }]).m;
  const m = run(S, [{ op: "table.update", table: "t1", grow: true, range: "A1:D6" }, { op: "table.update", table: "t1", grow: true, range: "A1:D4" }]).m;
  assert.equal(m.sheets.s1.tables[0].range, "A1:D6");
  assert.equal(run(m, [{ op: "table.update", table: "t1", range: "A1:D4" }]).m.sheets.s1.tables[0].range, "A1:D4");
});

test("rows and columns frozen up to one that was moved meanwhile are frozen up to where it is now", () => {
  const S = sheet(["a", "b", "c", "d", "e", "f"]);
  const frozen = (theirs, mine) => {
    const t = run(S, theirs);
    return run(t.m, followOps([{ op: "freeze", sheet: "s1", ...mine }], othersSince(t.moves.map((m, i) => ({ seq: i + 1, client: "they", ...m })), { seq: 0, by: ["me"] }), t.m.book).ops).m.sheets.s1.frozen;
  };
  // The same as when it had been frozen before they moved it.
  for (const theirs of [[{ op: "rows.insert", at: 1, count: 2 }], [{ op: "rows.insert", at: 4 }], [{ op: "rows.insert", at: 5 }], [{ op: "rows.delete", at: 2, count: 2 }], [{ op: "rows.delete", at: 4, count: 2 }], [{ op: "cols.insert", at: "A" }], [{ op: "cols.delete", at: "B" }]])
    for (const mine of [{ rows: 4 }, { cols: 2 }, { rows: 0 }, { rows: 4, cols: 2 }]) assert.deepEqual(frozen(theirs, mine), run(run(S, [{ op: "freeze", sheet: "s1", ...mine }]).m, theirs).m.sheets.s1.frozen, JSON.stringify([theirs, mine]));
});
