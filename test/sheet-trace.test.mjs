// Where a number in a sheet comes from (viewer/sheet-trace.js): what a cell is called by its row and its column, what its
// formula reads with each value, and the formulas and charts that read it. No browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import { refRange, tokenize } from "../viewer/sheet-formula.js";
import { createNames, traceOf } from "../viewer/sheet-trace.js";

const grid = (rows) => { const cells = {}; rows.forEach((row, i) => row.forEach((v, j) => { if (v !== "") cells[String.fromCharCode(65 + j) + (i + 1)] = typeof v === "string" && v.startsWith("=") ? { f: v } : { v }; })); return cells; };
const model = {
  book: { sheets: [{ id: "s1", name: "Harvest" }, { id: "s2", name: "Money in" }], names: {}, locale: "en-US" },
  sheets: {
    s1: { tables: [], charts: [{ id: "c1", at: "F1", range: "A1:B4", title: "Kilos by crop" }], cells: grid([["Crop", "Kilos", "Price", "Money"], ["Beans", 12, 3.5, "=B2*C2"], ["Kale", 7, 4, "=B3*C3"], ["Leeks", 20, 2, "=B4*C4"], ["Total", "=SUM(B2:B4)", "", "=SUM(D2:D4)"], [], ["VAT", 0.21], ["With VAT", "=D5*(1+B7)"]]) },
    s2: { tables: [], charts: [], cells: grid([["Harvest", "=Harvest!B8"], ["Shop", 40], ["In all", "=SUM(B1:B2)"]]) },
  },
};
const engine = createEngine(model);
const at = (a, sid = "s1") => { const r = Number(a.slice(1)) - 1, c = a.charCodeAt(0) - 65, f = model.sheets[sid].cells[a]?.f || ""; return traceOf({ engine, model }, { sid, r, c }, f ? tokenize(f).filter((t) => t.type === "ref").map((t) => ({ sid: t.sheet ? engine.sheetId(t.sheet) : sid, g: refRange(t), color: "#000", start: t.start, end: t.end })) : []); };

test("a cell is called by the words at the start of its row and over its column; an empty row ends the block", () => {
  const n = createNames(engine);
  assert.equal(n.of("s1", 1, 1), "Beans, Kilos");
  assert.equal(n.of("s1", 4, 3), "Total, Money");
  assert.equal(n.of("s1", 7, 1), "With VAT", "not the Kilos of the block above it");
  assert.equal(n.span("s1", { r1: 1, c1: 1, r2: 3, c2: 1 }), "Kilos");
  assert.equal(n.span("s1", { r1: 1, c1: 1, r2: 1, c2: 3 }), "Beans, Kilos to Money");
});

test("a formula's parts, by name and with their values, down to what was typed", () => {
  const vat = at("B8");
  assert.equal(vat.value.text, "133.1");
  assert.deepEqual(vat.reads.map((p) => [p.name, p.text, p.f]), [["Total, Money", "110", true], ["VAT", "0.21", false]]);
  const total = at("D5"), money = total.reads[0];
  assert.deepEqual([money.name, money.n, money.sum, money.cells.map((x) => `${x.name} ${x.text}`)], ["Money", 3, "110", ["Beans 42", "Leeks 40", "Kale 28"]]);
  assert.deepEqual([money.cells.map((x) => x.f), at("B5").reads[0].cells.map((x) => x.f)], [[true, true, true], [false, false, false]], "which of them are worked out themselves");
  assert.deepEqual(at("D2").reads.map((p) => [p.name, p.text, p.f]), [["Beans, Kilos", "12", false], ["Beans, Price", "3.5", false]]);
});

test("what reads a cell: formulas on every tab, and charts", () => {
  const beans = at("B2");
  assert.equal(beans.f, "");
  assert.deepEqual(beans.users.map((u) => [u.name, u.text]), [["Beans, Money", "42"], ["Total, Kilos", "39"]]);
  assert.deepEqual(beans.charts.map((c) => c.title), ["Kilos by crop"]);
  // and what reads those, nearest first, to the last one on another tab
  assert.deepEqual(beans.later.map((u) => [u.sid, u.name, u.text]), [["s1", "Total, Money", "110"], ["s1", "With VAT", "133.1"], ["s2", "Harvest", "133.1"], ["s2", "In all", "173.1"]]);
  assert.deepEqual(at("B3", "s2").later, []);
  assert.deepEqual(at("B8").users.map((u) => [u.sid, u.name, u.text]), [["s2", "Harvest", "133.1"]]);
});

test("a formula copied down is one line; a range of a whole column reads no further than the sheet goes", () => {
  const rows = [["Day", "Km", "Twice"]]; for (let i = 1; i <= 300; i++) rows.push([`Day ${i}`, i, `=B${i + 1}*$E$1`]); rows[0].push("Factor", 2);
  const m = { book: { sheets: [{ id: "s", name: "S" }], names: {}, locale: "en-US" }, sheets: { s: { tables: [], charts: [], cells: { ...grid(rows), G1: { f: "=SUM(B:B)" } } } } }, e = createEngine(m);
  const factor = traceOf({ engine: e, model: m }, { sid: "s", r: 0, c: 4 }, []);
  assert.deepEqual(factor.users.map((u) => [u.name, u.n]), [["Twice", 300]]);
  // a running total: its thousands of steps are one line, and a number every row uses has all of them
  const long = [["Day", "Km", "So far", "Share"]], N = 5000; for (let i = 2; i <= N; i++) long.push([`Day ${i}`, i % 9, i === 2 ? "=B2" : `=C${i - 1}+B${i}`, `=B${i}/$F$1`]); long[0].push("", 100);
  const lm = { book: { sheets: [{ id: "s", name: "S" }], names: {}, locale: "en-US" }, sheets: { s: { tables: [], charts: [], cells: grid(long) } } }, le = createEngine(lm), t = Date.now();
  const first = traceOf({ engine: le, model: lm }, { sid: "s", r: 1, c: 2 }, []);
  assert.deepEqual([first.users.map((u) => u.g.r1), first.later.length, first.later[0].n > 2000], [[2], 1, true]);
  assert.deepEqual(traceOf({ engine: le, model: lm }, { sid: "s", r: 0, c: 5 }, []).users.map((u) => u.n), [N - 1]);
  assert.ok(Date.now() - t < 4000, `${Date.now() - t} ms`);
  const all = traceOf({ engine: e, model: m }, { sid: "s", r: 0, c: 6 }, [{ sid: "s", g: { r1: 0, c1: 1, r2: 1048575, c2: 1 }, color: "#000", start: 5, end: 8 }]);
  assert.deepEqual([all.reads[0].name, all.reads[0].nums, all.reads[0].sum, all.reads[0].cells.length, all.reads[0].cells[0].name], ["Km", 300, "45150", 50, "Day 300"]);
});

test("a number used in every other row: each column is read once for the names of the cells, not again for each of them", () => {
  // the heading over them, no heading, and a second block with its own heading under an empty row
  for (const top of ["Tax", ""]) {
    const N = 4000, cells = { E1: { v: 0.21 }, ...(top ? { A2: { v: "Amount" }, C2: { v: top } } : {}) };
    for (let r = 3; r < N; r++) { cells[`A${r}`] = { v: r }; if (r % 2) cells[`C${r}`] = { f: `=A${r}*$E$1` }; }
    cells[`C${N + 2}`] = { v: "Later" }; for (let r = N + 3; r < N + 9; r += 2) { cells[`A${r}`] = { v: r }; cells[`A${r + 1}`] = { v: r }; cells[`C${r}`] = { f: `=A${r}*$E$1` }; }
    const m = { book: { sheets: [{ id: "s", name: "S" }], names: {}, locale: "en-US" }, sheets: { s: { tables: [], charts: [], cells } } }, e = createEngine(m);
    let reads = 0;
    const counted = { ...e, value: (...x) => { reads++; return e.value(...x); } };
    const { users } = traceOf({ engine: counted, model: m }, { sid: "s", r: 0, c: 4 }, []), names = createNames(e);
    assert.equal(users.length, 2002);
    assert.deepEqual([...new Set(users.map((u) => u.name))], [top, "Later"]);
    assert.ok(reads < N * 60, `${reads} cells read for ${N} rows`);
    // in any order the same words
    assert.deepEqual([3998, 2, 1000, N + 4, 3000].map((r) => names.of("s", r, 2)), [top, top, top, "Later", top]);
  }
});
