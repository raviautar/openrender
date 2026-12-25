// Ordinary big sheets work out whole, whatever they are opened by: the limit on steps is for formulas that never end. The
// sheets here have a tenth of the steps and a tenth of the work: 4,000 lookups in 10,000 rows, a running total down 22,000.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import "../viewer/sheet-fns.js";
import { addr } from "../viewer/sheet-formula.js";

const book = (cells, more = {}) => ({ book: { sheets: [{ id: "s1", name: "Sheet1" }], names: {}, locale: "en-US", ...more }, sheets: { s1: { cells } } });
const said = (v) => (v?.error ? String(v) : v);
const bad = (e, col, rows) => { let n = 0; for (let r = 0; r < rows; r++) if (e.value("s1", r, col)?.error) n++; return n; };

const TENTH = { steps: 1e7 };

test("lookups into a table of six columns", () => {
  const cells = {};
  for (let r = 1; r <= 3300; r++) { cells["A" + r] = { v: "K" + r }; for (let c = 1; c < 6; c++) cells[addr(r - 1, c)] = { v: r * c }; }
  for (let r = 1; r <= 1300; r++) cells["H" + r] = { f: `=VLOOKUP("K${r * 2}",$A$1:$F$3300,6,FALSE)` };
  const e = createEngine(book(cells), TENTH);
  assert.equal(bad(e, 7, 1300), 0);
  assert.equal(e.value("s1", 1299, 7), 13000);
});

test("a running total, and what counts on it", () => {
  const cells = { D1: { f: "=COUNT(C2:C7001)" }, D2: { f: "=COUNTIF(C2:C7001,\">0\")" } };
  for (let r = 2; r <= 7001; r++) { cells["B" + r] = { v: 1 }; cells["C" + r] = { f: `=SUM(B$2:B${r})` }; }
  const e = createEngine(book(cells), TENTH);
  assert.equal(said(e.value("s1", 7000, 2)), 7000);
  assert.equal(e.value("s1", 0, 3), 7000);
  assert.equal(e.value("s1", 1, 3), 7000);
});

test("conditions down a table of its own length, and a count of distinct values", () => {
  const cells = { F1: { f: "=SUMPRODUCT(1/COUNTIF(A1:A3000,A1:A3000))" } }, N = 3000;
  for (let r = 1; r <= N; r++) { cells["A" + r] = { v: "k" + (r % 50) }; cells["B" + r] = { v: 1 }; cells["C" + r] = { f: `=SUMIFS($B$1:$B$${N},$A$1:$A$${N},A${r},$B$1:$B$${N},">0")` }; }
  const e = createEngine(book(cells), TENTH);
  assert.equal(bad(e, 2, N), 0);
  assert.equal(e.value("s1", 0, 2), 60);
  assert.equal(Math.round(said(e.value("s1", 0, 5))), 50);
});

test("long lists sorted beside each other", () => {
  const cells = {}, N = 3000;
  for (let i = 1; i <= 8; i++) cells[addr(0, i * 11)] = { f: `=SORT(A1:J${N},1,${i % 2 ? 1 : -1})` };
  for (let r = 1; r <= N; r++) for (let c = 0; c < 10; c++) cells[addr(r - 1, c)] = { v: r * 10 + c };
  const e = createEngine(book(cells), TENTH);
  for (let i = 1; i <= 8; i++) assert.equal(said(e.value("s1", 0, i * 11)), i % 2 ? 10 : N * 10);
  assert.equal(said(e.value("s1", N - 1, 8 * 11 + 9)), 19);
});

test("a formula that never ends still gives up, and the ones beside it stand", () => {
  const cells = { B1: { v: 1 }, B2: { v: 2 }, B3: { v: 3 }, A4: { f: "=SUM(B1:B3)" } };
  const endless = ["=SUM(MAP(SEQUENCE(100000),LAMBDA(x,SUM(MAP(SEQUENCE(100000),LAMBDA(y,x*y))))))", "=SUM(SEQUENCE(1,1000000)*SEQUENCE(1000000))", "=SUM(SEQUENCE(100000)*TRANSPOSE(SEQUENCE(100000)))"];
  endless.forEach((f, i) => { cells["A" + (i + 1)] = { f }; });
  const e = createEngine(book(cells), TENTH);
  endless.forEach((f, i) => assert.equal(said(e.value("s1", i, 0)), "#ERROR!", f));
  assert.equal(e.value("s1", 3, 0), 6);
  for (const names of [{ Twice: "=Twice+Twice" }, { Twice: "=F(1)", F: "=LAMBDA(n,F(n+1)+F(n+2))" }]) {
    const t = Date.now(), v = said(createEngine(book({ A1: { f: "=Twice" } }, { names })).value("s1", 0, 0));
    assert.ok(["#NUM!", "#ERROR!"].includes(v), v);
    assert.ok(Date.now() - t < 60000);
  }
});

// A1 x, A2 y, A3 x, A5 z
const FEW = { A1: { v: "x" }, A2: { v: "y" }, A3: { v: "x" }, A5: { v: "z" } };
function one(f, more = {}) {
  const e = createEngine(book({ ...FEW, ...more, H1: { f } })), a = e.arrayAt("s1", 0, 7);
  return a ? a.map((r) => r.map(said)) : said(e.value("s1", 0, 7));
}
test("the row and column numbers of whole columns and rows go as far as the sheet is filled", () => {
  for (const col of ["A:A", "A1:A1048576", "A1:A500000"]) {
    const row = `ROW(${col})`;
    assert.equal(one(`=MAX((${col}<>"")*${row})`), 5, col);
    assert.equal(one(`=SUMPRODUCT((${col}="x")*${row})`), 4, col);
    assert.equal(one(`=MIN(IF(${col}="x",${row}))`), 1, col);
    assert.deepEqual(one(`=FILTER(${row},${col}="x")`), [[1], [3]], col);
    assert.equal(one(`=INDEX(${col},SMALL(IF(${col}="x",${row}),2))`), "x", col);
  }
  assert.equal(one('=MAX((A2:A1048576<>"")*ROW(A2:A1048576))'), 5);
  assert.equal(one("=ROWS(A:A)"), 1048576);
  assert.equal(one("=MAX(ROW(A1:A200))"), 200);
});

test("the column numbers of a whole row", () => {
  const e = createEngine(book({ A1: { v: "x" }, C1: { v: "c" }, B3: { f: '=SUMPRODUCT((1:1="c")*COLUMN(1:1))' } }));
  assert.equal(said(e.value("s1", 2, 1)), 3);
});

test("what the first functions gave stays: an argument left out is passed over where texts are joined and a 0 among numbers, and too many or too few is no error", () => {
  const cells = { A1: { v: 5 }, A2: { v: -1 } };
  for (const [f, v] of [['=CONCATENATE("a",,"b")', "ab"], ['=TEXTJOIN("-",FALSE,"a",,"b")', "a--b"], ["=MIN(A1,)", 0], ["=COUNT(A1,)", 2], ["=AVERAGE(,A2)", -0.5], ["=AND(,TRUE)", false],
    ["=LEN()", 0], ["=LEN(A1,A2)", 1], ["=ROUND(2.345,1,9)", 2.3], ["=TODAY(1)>0", true], ['=IFS(A1>1,"big",A2)', "big"], ['=IFERROR(A1,0,"x")', 5],
    ["=SUM(INDEX(A1:C5,0,1,1))", 4], ["=INDEX(A1:C5,1,1,2)", "#REF!"]]) {
    const e = createEngine(book({ ...cells, Z1: { f } }));
    assert.equal(said(e.value("s1", 0, 25)), v, f);
  }
});

test("a row a filter hides is left out of SUBTOTAL, also when it is hidden by hand or in a closed group", () => {
  const m = book({ B1: { v: "N" }, B2: { v: 1 }, B3: { v: 2 }, B4: { v: 3 }, B5: { v: 8 }, D1: { f: "=SUBTOTAL(9,B2:B5)" }, D2: { f: "=SUBTOTAL(109,B2:B5)" } });
  const S = m.sheets.s1, both = () => { const e = createEngine(m); return [e.value("s1", 0, 3), e.value("s1", 1, 3)]; };
  S.tables = [{ id: "t1", range: "B1:B5", header: true, filters: { 0: { values: ["2", "8"] } } }];
  assert.deepEqual(both(), [10, 10]);
  S.rows = { 2: { hidden: true } };
  assert.deepEqual(both(), [10, 10]);
  S.rows = { 5: { hidden: true } };
  assert.deepEqual(both(), [10, 2]);
  S.rows = {}; S.groups = [{ id: "g1", range: "2:4", closed: true }];
  assert.deepEqual(both(), [10, 8]);
});
