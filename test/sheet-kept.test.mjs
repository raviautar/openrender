// What many formulas ask of the same cells is worked out once and kept with them (viewer/sheet-kept.js). It must give
// exactly what going through the cells gives (createEngine's `slow`): the two held side by side on random sheets, with
// changes, rows put in and taken out, sorts, filters and undo in between. KEPT_ROUNDS=300 looks longer, KEPT_SEED=n starts
// elsewhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import "../viewer/sheet-fns.js";
import { AT } from "../viewer/sheet-kept.js";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { addr, parseAddr } from "../viewer/sheet-formula.js";
import { NOW } from "./sheet-fn.mjs";

function random(seed) {
  let h = seed | 0;
  const next = () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (a, b) => a + Math.floor(next() * (b - a + 1));
  return { int, one: (list) => list[int(0, list.length - 1)], often: (p) => next() < p };
}

// ---------- the cells: what looks alike and isn't, and what is alike and doesn't look it

const TEXTS = ["North", "north", "SOUTH", "South", "Süd", "É", "é", "İ", "i̇", "a*", "a?c", "abc", "~", "5", "05", "5.0", "1,200", "1200", "12%", "TRUE", "true", "", " ", "#N/A", "2026-01-05", "1/5/2026", "0.3", "x"];
const NUMBERS = [0, 1, 2, 5, 5, 7, -3, 0.3, 0.1 + 0.2, 12, 0.12, 1200, 28.999999999999996, 29, 46027, 1 / 3, 0.333333333333333, 1234567890123456, 1234567890123457, 1e-7, 9.5];
const SHARE = { mixed: 0.5, text: 0.85, number: 0.03 };      // how many of the cells are text
function cell(R, kind) {
  if (R.often(0.08)) return null;
  if (R.often(SHARE[kind])) return { v: R.one(TEXTS) };
  if (R.often(0.03)) return { v: R.often(0.5) };
  if (R.often(kind === "mixed" ? 0.02 : 0.004)) return { f: R.one(["=NA()", "=1/0"]) };
  return { v: R.often(0.7) ? R.one(NUMBERS) : R.int(-20, 60) / R.one([1, 1, 2, 4, 10]) };
}
function block(R, kinds, row, rows) {
  const out = {};
  for (let r = 0; r < rows; r++) kinds.forEach((kind, c) => { out[addr(row - 1 + r, c)] = cell(R, kind); });
  return out;
}

// ---------- the formulas: one a row, all asking much the same (E is the first of their columns)

// ranges(r) gives columns over the same rows: all n of them, the whole column, those up to row r, or those from it on.
// hows: the two ways of one sheet, so that several formulas ask of the same cells, some of the first few rows of them.
function rangesOf(R, n, hows) {
  const tab = R.often(0.2) ? "Two!" : "", how = R.one(hows);
  return (r, from, to = from) => tab + [`${from}$1:${to}$${n}`, `${from}:${to}`, `${from}$1:${to}${r}`, `${from}${r}:${to}$${n + 5}`, `$${from}$3:$${to}$${n - 2}`][how];
}
function formula(R, n, hows) {
  const at = rangesOf(R, n, hows);
  const key = R.one([(r) => `A${r}`, (r) => `B${r}`, (r) => `C${r}`, (r) => `A${r}&""`, ...['"north"', "5", '"5"', "0.3", "29", "TRUE", '"a*"', '"~*"', "0", "D1"].map((x) => () => x)]);
  const sign = R.one(["", "", "", "=", "<>", ">", ">=", "<", "<="]), when = (r) => (sign ? `"${sign}"&${key(r)}` : key(r));
  const piece = R.one(["LEFT(A#,1)", "LEFT(A#,2)", "RIGHT(A#,2)", "A#", '"o"', '"1"', '"~*"', '"N"', '"zz"']), round = R.one([['"*"&', '&"*"'], ["", '&"*"'], ['"*"&', ""], ['"?"&', '&"*"'], ['"a*"&', ""]]), like = (r) => round[0] + piece.replace("#", r) + round[1];
  const plain = R.one(['""', '"="', '"<>"', '"*o*"', '">2"', '"<>5"', '"=5"', "#N/A", "TRUE", '"x"']);
  const head = R.one(["B1", "C1", "B1:C2"]), total = R.one(["SUM", "MAX", "COUNT", "MIN", "AVERAGE", "COUNTA", "MEDIAN"]), late = (r) => `INDIRECT("${R.one(["K$1:K$" + n, "K$1:K" + Math.max(r, 2), "K:K"])}")`, match = R.one([0, 0, 1, -1, 2]), way = R.one([1, -1]);
  return R.one([
    (r) => `=SUM(${at(r, "B")})`,
    (r) => `=SUM(${at(r, "A", "C")})`,
    (r) => `=AVERAGE(${at(r, "B")})`,
    (r) => `=COUNT(${at(r, "C")})&"/"&COUNTA(${at(r, "C")})`,
    (r) => `=MAX(${at(r, "B")})-MIN(${at(r, "B")})`,
    (r) => `=MEDIAN(${at(r, "B")})`,
    (r) => `=LARGE(${at(r, "B")},${r % 9 + 1})+SMALL(${at(r, "B")},2)`,
    (r) => `=RANK(B${r},${at(r, "B")})`,
    (r) => `=PERCENTILE(${at(r, "B")},0.9)`,
    (r) => `=PERCENTRANK(${at(r, "B")},B${r})`,
    (r) => `=(B${r}-AVERAGE(${at(r, "B")}))/STDEV(${at(r, "B")})`,
    (r) => `=SUBTOTAL(${r % 11 + 1},${at(r, "B")})`,
    (r) => `=SUBTOTAL(${r % 11 + 101},${at(r, "B")})`,
    (r) => `=AGGREGATE(9,${r % 8},${at(r, "B")})`,
    (r) => `=SUMSQ(${at(r, "B")})+PRODUCT(${at(r, "B")})`,
    (r) => `=CORREL(${at(r, "B")},${at(r, "C")})`,
    (r) => `=COUNTIF(${at(r, "A")},${when(r)})`,
    (r) => `=COUNTIF(${at(r, "B")},${when(r)})`,
    (r) => `=COUNTIF(${at(r, "C")},${plain})`,
    (r) => `=COUNTIF(${at(r, "A", "C")},${when(r)})`,
    (r) => `=COUNTBLANK(${at(r, "C")})`,
    (r) => `=SUMIF(${at(r, "A")},${when(r)},${at(r, "B")})`,
    (r) => `=SUMIF(${at(r, "B")},${when(r)})`,
    (r) => `=AVERAGEIF(${at(r, "A")},${when(r)},${head})`,
    (r) => `=SUMIFS(${at(r, "B")},${at(r, "A")},${when(r)},${at(r, "C")},${plain})`,
    (r) => `=SUMIFS(${at(r, "B")},${at(r, "C")},C${r},${at(r, "A")},A${r})`,
    (r) => `=COUNTIFS(${at(r, "A")},${when(r)},${at(r, "C")},C${r})`,
    (r) => `=MAXIFS(${at(r, "B")},${at(r, "C")},C${r},${at(r, "A")},${when(r)})&MINIFS(${at(r, "B")},${at(r, "C")},C${r})`,
    (r) => `=AVERAGEIFS(${at(r, "B")},${at(r, "A")},${when(r)})`,
    (r) => `=VLOOKUP(${key(r)},${at(r, "A", "C")},${r % 5},FALSE)`,
    (r) => `=VLOOKUP(${key(r)},${at(r, "B", "C")},2,TRUE)`,
    (r) => `=MATCH(${key(r)},${at(r, "A")},0)`,
    (r) => `=MATCH(${key(r)},${at(r, "B")},${way})`,
    (r) => `=XMATCH(${key(r)},${at(r, "C")},${match},${way})`,
    (r) => `=XLOOKUP(${key(r)},${at(r, "A")},${at(r, "B")},"none",${match},${way})`,
    (r) => `=XLOOKUP(${key(r)},${at(r, "C")},${at(r, "B")})`,
    (r) => `=COUNTA(XLOOKUP(${key(r)},${at(r, "C")},${at(r, "A", "B")}))`,
    (r) => `=INDEX(${at(r, "B")},MATCH(${key(r)},${at(r, "A")},0))`,
    (r) => `=SUM(COUNTIF(${at(r, "A")},{"north",5,">3"}))`,
    (r) => `=SUMPRODUCT((${at(r, "A")}=A${r})*1)`,
    (r) => `=SUMPRODUCT((${at(r, "A")}=${key(r)})*(${at(r, "C")}${R.one(["=", "<>", ">", "<="])}C${r})*${at(r, "B")})`,
    (r) => `=SUMPRODUCT(--(${key(r)}=${at(r, "C")}),${at(r, "B")},${at(r, "B")})`,
    (r) => `=SUMPRODUCT((${at(r, "B")}>B${r})*1)+1`,
    (r) => `=SUMPRODUCT(${at(r, "B")}*(${at(r, "A")}=A${r})*1.21,${at(r, "C")})`,
    (r) => `=SUMPRODUCT((${at(r, "B")}=B${r})*(${at(r, "B")}*${at(r, "B")}),--(${at(r, "A")}<>"north"))`,
    (r) => `=SUMPRODUCT(${at(r, "A")}=A${r},${at(r, "B")})&"/"&SUMPRODUCT((${at(r, "A")}=A${r})*2,2*3)`,
    // a part of a text: somewhere in it, at its start, at its end, and with signs taken as they are
    (r) => `=COUNTIF(${at(r, "A")},${like(r)})&"/"&SUMIF(${at(r, "A")},${like(r)},${at(r, "B")})&"/"&COUNTIFS(${at(r, "A")},${like(r)},${at(r, "C")},C${r})`,
    (r) => `=IFERROR(VLOOKUP(${like(r)},${at(r, "A", "C")},2,FALSE),"none")&"/"&IFERROR(MATCH(${like(r)},${at(r, "C")},0),"none")`,
    (r) => `=XLOOKUP(${like(r)},${at(r, "A")},${at(r, "B")},"none",2,${way})&"/"&IFERROR(XMATCH(${like(r)},${at(r, "C")},2,${way}),"none")`,
    (r) => `=COUNTIF(${at(r, "A")},LEFT(A${r},1)&"*"&RIGHT(A${r},1))&"/"&IFERROR(MATCH("*"&LEFT(A${r},2)&"?*",${at(r, "A")},0),"none")&"/"&SUMIF(${at(r, "A")},"?"&MID(A${r},2,9),${at(r, "B")})`,
    // the numbers between two
    (r) => `=SUMIFS(${at(r, "B")},${at(r, "B")},">="&B${r},${at(r, "B")},"${R.one(["<", "<="])}"&B${r}+${R.one([1, 5, 40])})&"/"&COUNTIFS(${at(r, "B")},">"&B${r}-2,${at(r, "A")},${when(r)},${at(r, "B")},"<"&B${r})`,
    (r) => `=MAXIFS(${at(r, "C")},${at(r, "B")},"<"&B${r},${at(r, "B")},">"&B${r}-9)&"/"&IFERROR(AVERAGEIFS(${at(r, "B")},${at(r, "B")},">="&B${r}),"none")`,
    (r) => `=SUMPRODUCT((${at(r, "B")}>=B${r}-1)*(${at(r, "B")}<B${r}+3)*${at(r, "B")})`,
    (r) => `=SUMPRODUCT((B${r}${R.one(["<", ">=", "<="])}${at(r, "B")})*(${at(r, "A")}=A${r}))+1&"/"&SUMPRODUCT(--(${at(r, "B")}<B${r}),--(${at(r, "B")}>=B${r}-4))`,
    // a total up to a number, for all or for a group, and a place in an order within one
    (r) => `=SUMIFS(${at(r, "B")},${at(r, "C")},"${R.one(["<=", "<", ">", ">="])}"&C${r})&"/"&SUMIF(${at(r, "B")},"<="&B${r},${at(r, "C")})&"/"&IFERROR(AVERAGEIF(${at(r, "B")},">"&B${r},${at(r, "C")}),"none")`,
    (r) => `=SUMIFS(${at(r, "B")},${at(r, "A")},${when(r)},${at(r, "B")},"<="&B${r})&"/"&SUMIFS(${at(r, "C")},${at(r, "B")},">=1",${at(r, "A")},"<>north",${at(r, "B")},"<"&B${r})`,
    (r) => `=COUNTIFS(${at(r, "A")},A${r},${at(r, "B")},">"&B${r})+1&"/"&COUNTIFS(${at(r, "A")},${like(r)},${at(r, "B")},"<="&B${r})&"/"&SUMIFS(${at(r, "B")},${at(r, "B")},">-2",${at(r, "C")},"<="&C${r})`,
    (r) => `=SUMPRODUCT((${at(r, "A")}=A${r})*(${at(r, "B")}>B${r}))+1&"/"&SUMPRODUCT((${at(r, "A")}<>"north")*(B${r}>=${at(r, "B")})*2)&"/"&SUMPRODUCT(--(${at(r, "C")}<=C${r}),--(${at(r, "A")}=${key(r)}))`,
    // by several conditions
    (r) => `=IFERROR(MATCH(1,(${at(r, "A")}=${key(r)})*(${at(r, "C")}${R.one(["=", "<>", ">"])}C${r}),0),"none")&"/"&IFERROR(MATCH(TRUE,${at(r, "B")}>B${r},0),"none")&"/"&IFERROR(MATCH(1,--(${at(r, "A")}=A${r}),0),"none")`,
    (r) => `=XLOOKUP(1,(${at(r, "A")}=A${r})*(${at(r, "B")}=B${r}),${at(r, "C")},"none")&"/"&COUNTA(XLOOKUP(TRUE,${at(r, "A")}=${key(r)},${at(r, "A", "C")},7))`,
    (r) => `=SUM(FILTER(${at(r, "B")},${at(r, "A")}=${key(r)},0))&"/"&TEXTJOIN(",",TRUE,FILTER(${at(r, "A", "C")},(${at(r, "A")}=A${r})*(${at(r, "B")}>=B${r}),"none"))`,
    (r) => `=IFERROR(LOOKUP(2,1/((${at(r, "A")}=${key(r)})*(${at(r, "C")}=C${r})),${at(r, "B")}),"none")&"/"&IFERROR(LOOKUP(2,1/(${at(r, "A")}=A${r}),${at(r, "C")}),"none")`,
    (r) => `=${R.one(["SUM", "MAX", "MIN", "AVERAGE", "COUNT", "MEDIAN"])}(IF(${at(r, "A")}=${key(r)},${at(r, "B")}))&"/"&SUM(IF((${at(r, "A")}=A${r})*(${at(r, "B")}>B${r}),${at(r, "B")}))`,
    // by columns joined
    (r) => `=IFERROR(MATCH(A${r}&C${r},${at(r, "A")}&${at(r, "C")},0),"none")&"/"&XLOOKUP(A${r}&"|"&B${r},${at(r, "A")}&"|"&${at(r, "B")},${at(r, "C")},"none",0,${way})&"/"&COUNTA(XLOOKUP(B${r}&"",${at(r, "B")}&"",${at(r, "A", "C")},7))`,
    // the nearest number, of a list in any order
    (r) => `=XLOOKUP(B${r}+${R.one([0.5, -0.5, 0])},${at(r, "B")},${at(r, "A")},"none",${R.one([1, -1])},${way})`,
    (r) => `=IFERROR(XMATCH(B${r}*1.01,${at(r, "B")},${R.one([1, -1])},${way}),"none")`,
    // of cells that its text doesn't show, so they may be worked out after it, and it once more
    (r) => `=${total}(${late(r)})`,
    (r) => `=COUNTIF(${late(r)},K${r})&"/"&SUMIF(${late(r)},K${r})`,
    (r) => `=IFERROR(MATCH(K${r},${late(r)},0),"none")`,
    // by the cells above it in its own column, and by those of another such column
    (r) => (r < 3 ? `=B${r}` : `=${total}(E$1:E${r - 1})+N(B${r})`),
    (r) => (r < 3 ? `=B${r}` : `=IF(COUNTIF(E$1:E${r - 1},B${r}),"seen",B${r})`),
    (r) => `=SUM(E$1:E${r})&"/"&COUNTIF(E:E,E${r})&"/"&IFERROR(MATCH(E${r},E$1:E${n},0),"")&"/"&IFERROR(RANK(E${r},E:E),"")`,
  ]);
}

// ---------- the two ways, side by side

const shown = (v) => (v?.error ? v.error : v);
function apart(m, quick, slow) {
  const out = [];
  for (const { id } of m.book.sheets) for (const [a, raw] of Object.entries(m.sheets[id].cells)) {
    if (!raw?.f) continue;
    const { r, c } = parseAddr(a), p = shown(quick.value(id, r, c)), q = shown(slow.value(id, r, c));
    if (p !== q) out.push(`${id} ${a} ${raw.f}: ${JSON.stringify(p)}, the long way ${JSON.stringify(q)}`);
  }
  return out;
}
function round(seed) {
  const R = random(seed), n = R.int(36, 90), kinds = ["mixed", "number", R.one(["text", "mixed", "number"])], opts = { now: () => NOW };
  const m = { book: { ...emptyBook(), sheets: [{ id: "s1", name: "One" }, { id: "s2", name: "Two" }] }, sheets: { s1: emptySheet(), s2: emptySheet() } };
  const lines = {}, hows = [R.int(0, 4), R.int(0, 4)], made = Array.from({ length: 6 }, () => formula(R, n, hows));
  for (let r = 1; r <= n; r++) made.forEach((f, c) => { lines[addr(r - 1, 4 + c)] = { f: f(r) }; });
  for (let r = 1; r <= n; r++) lines[addr(r - 1, 10)] = { f: `=IF(C${r}="",A${r},IFERROR(B${r}+1,"none"))` };
  applySheetOps(m, [{ op: "cells.put", sheet: "s1", cells: block(R, kinds, 1, n) }, { op: "cells.put", sheet: "s2", cells: block(R, kinds, 1, R.int(34, 95)) }]);
  applySheetOps(m, [{ op: "cells.put", sheet: "s1", cells: lines }, { op: "table.add", sheet: "s1", range: `A1:C${n}`, own: true }]);
  const quick = createEngine(m, opts), undos = [];
  const check = (what) => {
    const bad = apart(m, quick, createEngine(m, { ...opts, slow: true }));
    assert.equal(bad.length, 0, `seed ${seed}, after ${what}:\n${bad.slice(0, 12).join("\n")}`);
  };
  check("opening");
  for (let i = 0; i < 6; i++) {
    const sheet = R.one(["s1", "s1", "s2"]), row = R.int(1, n), undo = undos.length && R.often(0.35);
    const change = R.one([
      () => ({ op: "cells.put", sheet, cells: { [addr(row - 1, R.int(0, 2))]: cell(R, "mixed") } }),
      () => ({ op: "cells.put", sheet, cells: { [addr(row - 1, 1)]: cell(R, "number") } }),
      () => ({ op: "cells.put", sheet, cells: block(R, kinds, row, R.int(2, 6)) }),
      () => ({ op: "cells.put", sheet, cells: block(R, kinds, n + 8, 2) }),
      () => ({ op: "cells.clear", sheet, range: `A${R.int(2, 20)}:C${R.int(21, 34)}` }),
      () => ({ op: "rows.insert", sheet, at: row, count: R.int(1, 3) }),
      () => ({ op: "rows.delete", sheet, at: R.int(2, 30), count: R.int(1, 3) }),
      () => ({ op: "sort", sheet, range: `A2:C${R.int(20, 34)}`, by: [{ col: R.one(["A", "B", "C"]), desc: R.often(0.5) }] }),
      () => ({ op: "filter.set", sheet: "s1", col: "B", test: "gt", value: R.int(-3, 12) }),
    ]);
    const ops = undo ? undos.pop() : [change()], done = applySheetOps(m, ops);
    if (!undo) undos.push(done.undo);
    quick.follow(done.changed);
    check(undo ? "undo" : JSON.stringify(ops[0]).slice(0, 200));
  }
}

const from = Number(process.env.KEPT_SEED || 1), rounds = Number(process.env.KEPT_ROUNDS || 25);
test("kept with the cells, everything is what going through them gives", () => { for (let i = 0; i < rounds; i++) round(from + i); });
test("and so it is when what takes many rows to be worth it is done from two on", () => {
  const was = { ...AT };
  Object.assign(AT, { few: 1, held: 150, asked: 1, long: 0 });
  try { for (let i = 0; i < rounds; i++) round(from + 5000 + i); } finally { Object.assign(AT, was); }
});

// ---------- a ledger: dates, kinds and amounts in cents, and the totals people put beside them

// n rows of A a date, B a kind, C an amount, D what it was; dates: "up", "down" or "any"
function ledger(R, n, dates) {
  const cells = {};
  for (let r = 1; r <= n; r++) {
    const day = dates === "up" ? r >> 2 : dates === "down" ? (n - r) >> 2 : R.int(0, n >> 2);
    Object.assign(cells, { [`A${r}`]: { v: 46000 + day }, [`B${r}`]: { v: R.one(["Rent", "rent", "Food", "Travel"]) }, [`C${r}`]: { v: R.int(-30000, 90000) / R.one([100, 100, 100, 1, 3]) }, [`D${r}`]: { v: `${R.one(["Mug", "Bowl", "Vase"])} ${R.one(["blue", "red"])} ${R.int(100, 140)}` } });
  }
  return cells;
}
const BESIDE = [
  (r, c) => `=SUMIFS(${c("C")},${c("A")},"<="&A${r})`,
  (r, c) => `=SUMIFS(${c("C")},${c("B")},B${r},${c("A")},"<="&A${r})`,
  (r, c) => `=SUMIF(${c("A")},"<"&A${r},${c("C")})&"/"&AVERAGEIF(${c("A")},">="&A${r},${c("C")})`,
  (r) => `=SUMIFS(C$1:C${r},B$1:B${r},B${r})&"/"&COUNTIFS(B$1:B${r},B${r},C$1:C${r},">0")`,
  (r) => `=SUMIFS(C$1:C${r},A$1:A${r},"<="&A${r},B$1:B${r},"<>rent")&"/"&SUMIF(A$1:A${r},">="&A${r}-9,C$1:C${r})`,
  (r, c) => `=SUMIFS(${c("C")},${c("A")},">="&A${r}-7,${c("A")},"<="&A${r},${c("B")},"Food")`,
  (r, c) => `=COUNTIFS(${c("B")},B${r},${c("C")},">"&C${r})+1&"/"&SUMPRODUCT((${c("B")}=B${r})*(${c("C")}>C${r}))+1`,
  (r, c) => `=SUMPRODUCT((${c("A")}<=A${r})*${c("C")})&"/"&SUMPRODUCT((${c("B")}=B${r})*(${c("A")}<=A${r})*${c("C")}*1.21)`,
  (r, c) => `=SUMPRODUCT(--(${c("A")}<A${r}),${c("C")},${c("A")})&"/"&SUMPRODUCT((${c("A")}>A${r})*(${c("B")}<>"rent")*3)`,
  (r, c) => `=SUMIFS(${c("C")},${c("C")},">10",${c("A")},"<="&A${r})&"/"&SUMIFS(${c("C")},${c("C")},"<="&C${r},${c("A")},"<="&A${r})`,
  (r, c) => `=COUNTIF(${c("D")},LEFT(D${r},3)&"*"&RIGHT(D${r},3))&"/"&SUMIF(${c("D")},"*"&MID(D${r},3,5)&"*",${c("C")})&"/"&COUNTIFS(${c("D")},"?"&MID(D${r},2,4)&"*",${c("A")},"<="&A${r})`,
];
test("a ledger's totals up to a date, for a kind, and places in an order: to the last digit what adding up row by row gives, also as it changes", () => {
  const was = { ...AT };
  Object.assign(AT, { few: 3, asked: 2, long: 100 });
  try {
    for (let i = 0; i < (rounds >> 1); i++) {
      const R = random(from + 9000 + i), n = R.int(70, 160), dates = R.one(["up", "up", "down", "any"]), m = { book: emptyBook(), sheets: { s1: emptySheet() } }, whole = R.often(0.3), c = (x) => (whole ? `${x}:${x}` : `${x}$1:${x}$${n}`);
      const cells = ledger(R, n, dates);
      for (let r = 1; r <= n; r++) BESIDE.forEach((f, k) => { cells[addr(r - 1, 5 + k)] = { f: f(r, c) }; });
      applySheetOps(m, [{ op: "cells.put", sheet: "s1", cells }]);
      const quick = createEngine(m, { now: () => NOW });
      const check = (what) => { const bad = apart(m, quick, createEngine(m, { now: () => NOW, slow: true })); assert.equal(bad.length, 0, `seed ${from + 9000 + i}, ${dates}, after ${what}:\n${bad.slice(0, 8).join("\n")}`); };
      check("opening");
      for (let k = 0; k < 4; k++) {
        const row = R.int(1, n), op = R.one([
          () => ({ op: "cells.put", sheet: "s1", cells: { [`C${row}`]: { v: R.int(-999, 99999) / 100 } } }),
          () => ({ op: "cells.put", sheet: "s1", cells: { [`A${row}`]: { v: 46000 + R.int(0, 40) } } }),
          () => ({ op: "cells.put", sheet: "s1", cells: { [`B${row}`]: { v: "Food" }, [`D${row}`]: { v: "Mug green 7" } } }),
          () => ({ op: "cells.put", sheet: "s1", cells: { [`${R.one(["A", "C"])}${row}`]: R.one([null, { v: "n/a" }, { f: "=1/0" }]) } }),
          () => ({ op: "rows.insert", sheet: "s1", at: row, count: 2 }),
          () => ({ op: "rows.delete", sheet: "s1", at: row, count: 1 }),
        ])();
        quick.follow(applySheetOps(m, [op]).changed);
        check(JSON.stringify(op));
      }
    }
  } finally { Object.assign(AT, was); }
});
test("on every row of a long list they are there in a moment, not after a minute", () => {
  const N = 16000, R = random(3), base = ledger(R, N, "up"), c = (x) => `${x}$1:${x}$${N}`;
  for (let r = 1; r <= N; r++) base[`D${r}`] = { v: `${R.one(["Mug", "Bowl", "Vase"])} ${R.one(["blue", "red"])} ${R.int(1000, 9000)}` };
  const time = (f) => {
    const cells = { ...base };
    for (let r = 1; r <= N; r++) cells[`F${r}`] = { f: f(r) };
    const t = performance.now(), e = createEngine({ book: { ...emptyBook(), sheets: [{ id: "s1", name: "One" }] }, sheets: { s1: { ...emptySheet(), cells } } }, { now: () => NOW });
    for (let r = 0; r < N; r++) assert.ok(!e.value("s1", r, 5)?.error);
    return performance.now() - t;
  };
  // (as long as a plain sum in each row takes, many times over: a busy computer is slow in both)
  const plain = Math.max(time((r) => `=C${r}*2`), time((r) => `=C${r}*2`)), most = Math.max(1500, plain * 12);
  for (const f of [
    (r) => `=SUMIFS(${c("C")},${c("A")},"<="&A${r})`,
    (r) => `=SUMIFS(C$1:C${r},B$1:B${r},B${r},A$1:A${r},"<="&A${r})`,
    (r) => `=SUMPRODUCT((${c("A")}<=A${r})*${c("C")})`,
    (r) => `=SUMPRODUCT((${c("B")}=B${r})*(${c("C")}>C${r}))+1`,
    (r) => `=COUNTIFS(${c("B")},B${r},${c("C")},">"&C${r})+1`,
    (r) => `=COUNTIF(${c("D")},LEFT(D${r},3)&"*"&RIGHT(D${r},4))`,
  ]) { const ms = time(f); assert.ok(ms < most, `${f(N)} took ${Math.round(ms)} ms, a plain sum ${Math.round(plain)}`); }
});

// ---------- the corners a random sheet seldom comes by

// a sheet of 60 rows: A x or y, B the row's number, C ten times that; f: more cells
function sixty(f) {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } }, cells = {};
  for (let r = 1; r <= 60; r++) Object.assign(cells, { [`A${r}`]: { v: r % 3 ? "x" : "y" }, [`B${r}`]: { v: r }, [`C${r}`]: { v: r * 10 } });
  applySheetOps(m, [{ op: "cells.put", sheet: "s1", cells: { ...cells, ...Object.fromEntries(Object.entries(f).map(([a, x]) => [a, { f: x }])) } }]);
  const open = () => createEngine(m, { now: () => NOW }), look = (e) => (a) => { const { r, c } = parseAddr(a); return shown(e.value("s1", r, c)); };
  const e = open();
  return { at: look(e), opened: (a) => look(open())(a), run: (...ops) => { const done = applySheetOps(m, ops); e.follow(done.changed); return done.undo; } };
}

test("SUMIF from two columns whose first cells hold the same is two answers", () => {
  const S = sixty({ E1: '=SUMIF(A1:A60,"y",B1)', E2: '=SUMIF(A1:A60,"y",C1)', E3: '=AVERAGEIF(A1:A60,"y",C1:C2)' });
  assert.deepEqual([S.at("E1"), S.at("E2"), S.at("E3")], [630, 6300, 315]);
  S.run({ op: "cells.set", at: "B1", values: [[7, 7]] });
  assert.deepEqual([S.at("E1"), S.at("E2"), S.at("E3")], [630, 6300, 315]);
});

test("a range and a longer one from the same cell, in one formula, are two ranges", () => {
  const S = sixty({ E1: "=SUMPRODUCT(--(B1:B40=B1:B60))", E2: "=SUM(B1:B40,B1:B60)", E3: "=SUM(IFERROR(B1:B40+B1:B60,0))", E4: "=COUNT(B1:B40)&COUNT(B1:B60)&COUNT(B1:B40)" });
  assert.deepEqual([S.at("E1"), S.at("E2"), S.at("E3"), S.at("E4")], ["#N/A", 820 + 1830, 1640, "406040"]);
});

test("a lookup in the first rows of a range finds nothing below them, however long the one kept is", () => {
  const f = { A50: '="z"', A55: '="Z"' };
  for (let r = 1; r <= 5; r++) Object.assign(f, { [`E${r}`]: '=MATCH("z",A$1:A$60,0)', [`F${r}`]: '=IFNA(MATCH("z",A$1:A$40,0),"none")', [`G${r}`]: '=XLOOKUP("y",A$1:A$40,B$1:B$40,"none",0,-1)&"/"&XLOOKUP("z",A$1:A$52,B$1:B$52,"none",0,-1)' });
  const S = sixty(f);
  assert.deepEqual(["E5", "F5", "G5"].map(S.at), [50, "none", "39/50"]);
});

test("SUBTOTAL follows a filter whose own column is worked out in the same change", () => {
  const f = { E1: "=SUBTOTAL(9,B2:B60)", E2: "=SUBTOTAL(9,B2:B60)", F1: "=1" };
  for (let r = 2; r <= 60; r++) f[`D${r}`] = `=B${r}*F$1`;
  const S = sixty(f);
  S.run({ op: "table.add", range: "A1:D60", own: true }, { op: "filter.set", col: "D", test: "gt", value: 100 });
  assert.deepEqual([S.at("E1"), S.at("E2")], [0, 0]);
  S.run({ op: "cells.set", at: "F1", values: [[10]] });
  assert.deepEqual([S.at("E1"), S.at("E2")], [1830 - 55, 1830 - 55]);
  assert.deepEqual([S.opened("E1"), S.opened("E2")], [1830 - 55, 1830 - 55]);
  const undo = S.run({ op: "cells.set", at: "D3", values: [[500]] });      // typed in the filter's column, which they don't read
  assert.deepEqual([S.at("E1"), S.at("E2")], [1830 - 55 + 3, 1830 - 55 + 3]);
  S.run(...undo);
  assert.deepEqual([S.at("E1"), S.at("E2")], [1830 - 55, 1830 - 55]);
});

test("empty cells counted down a whole column end where the sheet does, also after rows at its end came and went", () => {
  const S = sixty({ E1: '=COUNTIF(A:A,"<>x")', E2: "=COUNTBLANK(B:B)", E3: '=COUNTIFS(A:A,"<>x",B:B,"<>5")', E4: '=SUMPRODUCT(--(A:A=""))', E5: '=COUNTIF(A:A,"x")' });
  const all = () => ["E1", "E2", "E3", "E4", "E5"].map(S.at);
  assert.deepEqual(all(), [20, 0, 20, 0, 40]);
  const undo = S.run({ op: "cells.set", at: "C70", values: [[1]] });      // a column none of them reads
  assert.deepEqual(all(), [30, 10, 30, 10, 40]);
  S.run(...undo);
  assert.deepEqual(all(), [20, 0, 20, 0, 40]);
});

test("a total by OFFSET or INDIRECT over a column worked out after it goes on from the rows above, cents and all", () => {
  const f = {};
  for (let r = 1; r <= 60; r++) f[`D${r}`] = `=B${r}*0.1`;
  for (let r = 1; r <= 5; r++) Object.assign(f, { [`A${r}`]: "=SUM(OFFSET(D1,0,0,60,1))", [`C${r}`]: '=AVERAGE(INDIRECT("D1:D60"))' });
  const S = sixty(f);
  assert.deepEqual([S.at("A1"), S.at("C1"), S.at("A5"), S.at("C5")], [183, 3.05, 183, 3.05]);      // (they said #VALUE!)
  S.run({ op: "cells.set", at: "B41", values: [[1041]] });
  assert.deepEqual([S.at("A1"), S.at("A5"), S.opened("A3")], [283, 283, 283]);
});
