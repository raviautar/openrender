// Other numbers tried in a sheet (viewer/sheet-try.js): which typed numbers are behind a result, which results a number
// leads to, and how far and how finely its slider goes. No browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import { refRange, tokenize } from "../viewer/sheet-formula.js";
import { behind, endsOf, inputsOf, reach } from "../viewer/sheet-try.js";

const cells = {}; [["Crop", "Kilos", "Price", "Money"], ["Beans", 12, 3.5, "=B2*C2"], ["Kale", 7, 4, "=B3*C3"], ["Leeks", 20, 2, "=B4*C4"], ["Total", "", "", "=SUM(D2:D4)"], ["VAT", 0.21], ["With VAT", "=D5*(1+B6)"], ["Day", 46000], ["Paid", "=IF(B8>0,B7,0)"]].forEach((row, i) => row.forEach((v, j) => { if (v !== "") cells[String.fromCharCode(65 + j) + (i + 1)] = typeof v === "string" && v.startsWith("=") ? { f: v } : { v }; }));
cells.B8.fmt = "yyyy-mm-dd";
const model = { book: { sheets: [{ id: "s1", name: "S" }], names: {}, locale: "en-US" }, sheets: { s1: { cells, charts: [], tables: [] } } }, engine = createEngine(model);
const refsIn = (f, sid) => tokenize(f).filter((t) => t.type === "ref").map((t) => ({ sid, g: refRange(t) }));
const at = (a) => ({ sid: "s1", r: Number(a.slice(1)) - 1, c: a.charCodeAt(0) - 65 }), name = (x) => String.fromCharCode(65 + x.c) + (x.r + 1);

test("the typed numbers behind a result, nearest first, six at most; a day is none", () => {
  const of = (a) => { const x = at(a); return inputsOf({ engine, model }, x.sid, x.r, x.c, refsIn).map(name); };
  assert.deepEqual(of("B7"), ["B6", "B2", "C2", "B3", "C3", "B4"]);
  assert.deepEqual(of("D2"), ["B2", "C2"]);
  // all of them, for the panel to name the ones it gives no slider yet
  const all = (a) => { const x = at(a); return inputsOf({ engine, model }, x.sid, x.r, x.c, refsIn, 40).map(name); };
  assert.deepEqual(all("B7"), ["B6", "B2", "C2", "B3", "C3", "B4", "C4"]);
  assert.ok(engine.show("s1", 7, 1).text.startsWith("2025-12"), "B8 shows a day");
  assert.ok(!of("B9").includes("B8"), "a day has no slider");
});

test("a long list behind a result: its first numbers are listed, all are counted, and B2:B goes as far as it is filled", () => {
  const make = (n, ...f) => { const c = { C1: { v: 5 }, C2: { v: 7 } }; for (let i = 2; i < n + 2; i++) c[`B${i}`] = { v: i }; f.forEach((x, i) => { c[`E${i + 1}`] = { f: x }; }); const m = { book: model.book, sheets: { s1: { cells: c, charts: [], tables: [] } } }; return { model: m, engine: createEngine(m) }; };
  const of = (G, row, most = 40) => { const x = behind(G, "s1", row, 4, refsIn, most); return [x.list.length, x.all, x.left.size, x.more]; };
  const sixty = make(60, "=SUM(B2:B61)*C1+C2", "=SUM(B2:B61)", "=SUM(B2:B)", "=SUM(B2:B31)*C1");
  assert.deepEqual([0, 1, 2, 3].map((r) => of(sixty, r)), [[40, 62, 22, false], [40, 60, 20, false], [40, 60, 20, false], [31, 31, 0, false]]);
  assert.deepEqual(behind(sixty, "s1", 0, 4, refsIn, 40).list.slice(0, 3).map(name), ["C1", "C2", "B2"], "the few before the long list");
  assert.deepEqual(of(make(30000, "=SUM(B2:B)"), 0), [40, 20000, 19960, true]);
  assert.equal(behind(make(30000, "=SUM(B2:B)"), "s1", 0, 4, refsIn, 40, true).list.length, 40, "enough to know there are some");
});

test("the results a number leads to: what nothing else reads", () => {
  const of = (a) => { const x = at(a); return endsOf(engine, x.sid, x.r, x.c).map(name); };
  assert.deepEqual(of("B2"), ["B9"]);
  assert.deepEqual(of("B9"), []);
  // a formula that says only an error is no result: what leads into it is
  const more = structuredClone(model); more.sheets.s1.cells.B10 = { f: "=B7/A20" };
  const e2 = createEngine(more), ends = (a) => { const x = at(a); return endsOf(e2, x.sid, x.r, x.c).map(name); };
  assert.equal(e2.show("s1", 9, 1).text, "#DIV/0!");
  assert.deepEqual(ends("B2"), ["B9"]);
  more.sheets.s1.cells.B9 = { v: 1 };
  assert.deepEqual((() => { const e3 = createEngine(more), x = at("B2"); return endsOf(e3, x.sid, x.r, x.c).map(name); })(), ["B7"]);
});

test("a slider goes from nothing to twice the number, in steps of its kind", () => {
  assert.deepEqual(reach(12, "General"), { min: 0, max: 24, step: 1 });
  assert.deepEqual(reach(3.5, "General"), { min: 0, max: 7, step: 0.05 });
  assert.deepEqual(reach(0.21, "0%"), { min: 0, max: 0.42, step: 0.005 });
  assert.deepEqual(reach(-400, "General"), { min: -800, max: 0, step: 5 });
  assert.deepEqual(reach(250000, "#,##0"), { min: 0, max: 500000, step: 5000 });
  assert.deepEqual(reach(0, "General"), { min: 0, max: 100, step: 1 });
});
