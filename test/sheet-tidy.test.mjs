// What's off in a sheet that came from a file, and each fix (viewer/sheet-tidy.js): only what is there is said, nothing
// changes by itself, a fix is one step that one undo takes back, and a fix that would change what a formula shows is
// known before (sheet-sort.js valueChanges). Remove duplicates and Split into columns for any selection. Made-up files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { findIssues, repeatsIn, splitPlan, deleteRows } from "../viewer/sheet-tidy.js";
import { valueChanges, sayChanges } from "../viewer/sheet-sort.js";
import { MESSY_OPS } from "./messy-sales.mjs";

function book(rows, more = []) {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: rows }, ...more]);
  const engine = createEngine(m);
  return { m, engine, value: (r, c) => engine.value("s1", r, c) };
}
const grid = (m, rows, cols) => { const e = createEngine(m), out = []; for (let r = 0; r < rows; r++) { const l = []; for (let c = 0; c < cols; c++) l.push(e.value("s1", r, c) ?? ""); out.push(l.join("|").replace(/\|+$/, "")); } return out; };
const fix = (m, ops) => { const { undo } = applySheetOps(m, ops); return undo; };
const same = (cells) => JSON.stringify(Object.keys(cells).sort().map((k) => [k, cells[k]]));
// as an Excel file holding the number 45 as text brings it in (typing 45 makes a number)
const exported = () => { const b = book(EXPORT); b.m.sheets.s1.cells.C5 = { v: "45" }; const e = createEngine(b.m); return { m: b.m, value: (r, c) => e.value("s1", r, c) }; };

// an export with every problem: a repeated order, a space after a shop, an amount kept as text, a typed total
const EXPORT = [["Shop", "Day", "Amount"], ["Leiden ", "Mon", 12.5], ["Utrecht", "Tue", 30], ["Utrecht", "Tue", 30], ["Delft", "Wed", "45"], ["Gouda", "Thu", 20], ["Total", "", 137.5]];

test("an export with a repeat, a stray space, a number as text and a typed total: each said, with its fix", () => {
  const { m, value } = exported();
  const said = findIssues(m, "s1", value);
  assert.deepEqual(said.map((x) => x.kind), ["repeats", "spaces", "text", "total"]);
  assert.match(said[0].text, /A row is there twice \(row 4\)/);
  assert.match(said[1].text, /Spaces around the words in 1 cell \(“Leiden ”\)/);
  assert.match(said[2].text, /A number is kept as text \(“45”\)/);
  assert.match(said[3].text, /The total in C7 is typed, so it won't follow a change above it/);
  assert.equal(grid(m, 7, 3)[1], "Leiden |Mon|12.5", "nothing changed by itself");
});

test("each fix is one step, one undo brings back exactly what was there, and the line then says the rest", () => {
  const { m, value } = exported();
  const before = same(m.sheets.s1.cells);
  for (const kind of ["repeats", "spaces", "text", "total"]) {
    const e = createEngine(m), issue = findIssues(m, "s1", (r, c) => e.value("s1", r, c)).find((x) => x.kind === kind);
    const undo = fix(m, issue.ops);
    const e2 = createEngine(m), left = findIssues(m, "s1", (r, c) => e2.value("s1", r, c)).map((x) => x.kind);
    assert.ok(!left.includes(kind), `${kind} is fixed`);
    applySheetOps(m, undo);
    assert.equal(same(m.sheets.s1.cells), before, `one undo of ${kind}`);
  }
  // all of them, one after the other
  for (;;) { const e = createEngine(m), [x] = findIssues(m, "s1", (r, c) => e.value("s1", r, c)); if (!x) break; fix(m, x.ops); }
  assert.deepEqual(grid(m, 6, 3), ["Shop|Day|Amount", "Leiden|Mon|12.5", "Utrecht|Tue|30", "Delft|Wed|45", "Gouda|Thu|20", "Total||107.5"]);
  assert.equal(m.sheets.s1.cells.C6.f, "=SUM(C2:C5)");
  void value;
});

test("a clean file says nothing", () => {
  const { m, value } = book([["Shop", "Amount"], ["Leiden", 12], ["Delft", 30], ["Total", "=SUM(B2:B3)"]]);
  assert.deepEqual(findIssues(m, "s1", value), []);
});

test("codes that look like numbers in a column of words aren't numbers kept as text", () => {
  const { m, value } = book([["Item", "Code"], ["Pen", "007"], ["Tape", "Z12"], ["Ink", "Q9"]]);
  assert.deepEqual(findIssues(m, "s1", value).map((x) => x.kind), []);
});

test("a fix that changes what a formula shows is known before: removing a repeat under a SUM", () => {
  const { m } = book([["Item", "Cost"], ["Pen", 4], ["Pen", 4], ["Ink", 6], ["Total", "=SUM(B2:B4)"]]);
  const reps = repeatsIn(m, "s1", { r1: 0, c1: 0, r2: 4, c2: 1 }, (r, c) => createEngine(m).value("s1", r, c));
  assert.deepEqual(reps.map((x) => x.r), [2]);
  const ch = valueChanges(m, deleteRows("s1", reps.map((x) => x.r)));
  assert.deepEqual(ch.map((x) => [x.label, x.was, x.now]), [["Total", 14, 10]]);
  assert.equal(sayChanges(ch), "“Total” (B5) goes from 14 to 10");
  // money as the sheet shows it, not 584220
  applySheetOps(m, [{ op: "cells.format", sheet: "s1", range: "B2:B5", fmt: '"€" #,##0' }, { op: "cells.set", sheet: "s1", at: "B2", values: [[292110]] }, { op: "cells.set", sheet: "s1", at: "B3", values: [[292110]] }]);
  assert.equal(sayChanges(valueChanges(m, deleteRows("s1", [2]))), "“Total” (B5) goes from € 584,226 to € 292,116");
  // and a change that moves nothing a formula reads says nothing
  assert.deepEqual(valueChanges(m, [{ op: "cells.set", at: "D9", values: [["x"]] }]), []);
});

test("Remove duplicates judged by the selected columns only", () => {
  const { m, value } = book([["Name", "City", "Age"], ["Ann", "Leiden", 30], ["Bo", "Leiden", 41], ["Ann", "Delft", 30]]);
  assert.deepEqual(repeatsIn(m, "s1", { r1: 0, c1: 0, r2: 3, c2: 2 }, value).map((x) => x.r), []);
  assert.deepEqual(repeatsIn(m, "s1", { r1: 0, c1: 0, r2: 3, c2: 2 }, value, [0]).map((x) => [x.r, x.first]), [[3, 1]]);
  assert.deepEqual(repeatsIn(m, "s1", { r1: 0, c1: 0, r2: 3, c2: 2 }, value, [1]).map((x) => x.r), [2]);
});

test("Remove duplicates compares what the cells hold: worked-out values, and words whatever their capitals", () => {
  const { m, value } = book([["Name", "Hours", "Rate", "Pay"], ["Anna", 2, 5, "=B2*C2"], ["Anna", 2, 5, "=B3*C3"], ["anna", 2, 5, 10], ["Bo", 2, 5, "=B5*C5"], ["Bo", "'2", 5, "=C6*2"], ["Cy", 0.3, 1, 0.3], ["Cy", "=0.1+0.2", 1, "=B8"]]);
  assert.equal(m.sheets.s1.cells.B6.v, "2");
  const g = { r1: 0, c1: 0, r2: 7, c2: 3 };
  assert.deepEqual(repeatsIn(m, "s1", g, value).map((x) => [x.r, x.first]), [[2, 1], [3, 1], [7, 6]]);
  const line = findIssues(m, "s1", value).find((x) => x.kind === "repeats");
  assert.equal(line.text, "3 rows are there twice (row 3, 4, 8)");
  // an error is the same as an error of its kind only, and two rows apart in one value stay
  const e = book([["A", "B"], ["x", "=1/0"], ["x", "=NA()"], ["x", "=2/0"], ["x", "=1+1"], ["x", "=1+2"]]);
  assert.deepEqual(repeatsIn(e.m, "s1", { r1: 0, c1: 0, r2: 5, c2: 1 }, e.value).map((x) => [x.r, x.first]), [[3, 1]]);
});
test("formulas filled down under a list, subtotals that come to the same and a list a formula spreads are no repeats", () => {
  const { m, value } = book([["Name", "Hours", "Pay"], ["Anna", 2, "=B2*5"], ["Bo", 3, "=B3*5"], ["", "", "=B4*5"], ["", "", "=B5*5"], ["", "", '=IF(A6="","",1)'], ["", "", '=IF(A7="","",1)']]);
  assert.deepEqual(findIssues(m, "s1", value).filter((x) => x.kind === "repeats"), []);
  assert.deepEqual(repeatsIn(m, "s1", { r1: 0, c1: 0, r2: 6, c2: 2 }, value).map((x) => x.r), [4], "asked for by hand, a row that holds 0 like the one above it is one");
  const t = book([["Shop", "Sales"], ["North", 10], ["South", 4], ["Total", "=SUM(B2:B3)"], ["East", 8], ["West", 6], ["Total", "=SUM(B5:B6)"]]);
  assert.deepEqual(findIssues(t.m, "s1", t.value).filter((x) => x.kind === "repeats"), []);
  const s = book([["Name", "", "", "=A1:A4"], ["Ann"], ["Bo"], ["Ann"]]);
  assert.equal(s.value(3, 3), "Ann");
  assert.deepEqual(repeatsIn(s.m, "s1", { r1: 0, c1: 3, r2: 3, c2: 3 }, s.value).map((x) => x.r), []);
});
test("codes under a later heading in their column aren't offered as numbers; amounts kept as text under one are", () => {
  const { m, value } = asTextBook([
    ["Row", "Line", "Jan"], [11, "Income", 320], [18, "Costs", 135], ["", "", ""],
    ["", "Costs over the year", ""], ["Code", "Item", "Budget"], ["5000", "Wood", 1176], ["5010", "Fittings", "258"], ["", "", ""], ["Running costs", "", ""], ["6000", "Wages", "1344"], ["6100", "Rent", 312],
    ["", "", ""], ["Amount", "Paid by", "Phone"], ["12.50", "Ann", "612345678"], ["30", "Bo", "687654321"],
  ]);
  const t = findIssues(m, "s1", value).find((x) => x.kind === "text");
  assert.deepEqual(t.cells, ["A15", "A16", "C8", "C11"]);
  // an id with a zero in front keeps its own list's ids, not the amounts of the list above it
  const two = asTextBook([["Item", "Cost"], ["Pen", 4], ["Ink", "12.5"], ["Tape", 3], ["", ""], ["Item", "Ref"], ["Pen", "0071"], ["Ink", "122"]]);
  assert.deepEqual(findIssues(two.m, "s1", two.value).find((x) => x.kind === "text").cells, ["B3"]);
});
test("counts over 999 have their comma", () => {
  const { m, value } = book([["Region", "Amount"], ...Array.from({ length: 5200 }, (_, i) => [i % 3 ? "North" : "north", i + 0.5])]);
  const x = findIssues(m, "s1", value).find((i) => i.kind === "names");
  assert.match(x.text, /^1,734 names are written another way/);
  assert.match(x.warn, /, and 1,731 more$/);
});

test("Split into columns: at the separator most cells have, numbers as numbers, the columns to the right make room", () => {
  const { m, value } = book([["Name;Age", "Note"], ["Ann;30", "x"], ["Bo;41", "y"], ["Cy", "z"]]);
  const p = splitPlan(m, "s1", { r1: 0, c1: 0, r2: 3, c2: 0 }, value);
  assert.deepEqual([p.sep, p.name, p.cols], [";", "semicolons", 2]);
  const undo = fix(m, p.ops);
  assert.deepEqual(grid(m, 4, 3), ["Name|Age|Note", "Ann|30|x", "Bo|41|y", "Cy||z"]);
  assert.equal(typeof m.sheets.s1.cells.B2.v, "number");
  applySheetOps(m, undo);
  assert.deepEqual(grid(m, 4, 3), ["Name;Age|Note", "Ann;30|x", "Bo;41|y", "Cy|z"]);
  // names with a space: split at spaces when asked
  const b = book([["Ann de Vries"], ["Bo Jansen"]]);
  assert.deepEqual(splitPlan(b.m, "s1", { r1: 0, c1: 0, r2: 1, c2: 0 }, b.value, " ").cols, 3);
  assert.match(splitPlan(b.m, "s1", { r1: 0, c1: 0, r2: 1, c2: 0 }, b.value, ";").why, /more than one part/);
});

test("Split into columns next to a total across the row: the change is known before", () => {
  const { m, value } = book([["a,b", 1, 2, "=SUM(A1:C1)"]]);
  const p = splitPlan(m, "s1", { r1: 0, c1: 0, r2: 0, c2: 0 }, value);
  assert.equal(p.cols, 2);
  assert.deepEqual(valueChanges(m, p.ops).length, 0, "the sum's range grows with the new column; it still shows 3");
});

// as an Excel file holding them as text brings them in
function asTextBook(rows) {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  rows.forEach((row, r) => row.forEach((v, c) => { if (v !== "") m.sheets.s1.cells[String.fromCharCode(65 + c) + (r + 1)] = { v }; }));
  const e = createEngine(m);
  return { m, value: (r, c) => e.value("s1", r, c) };
}

test("what only looks like a number is never offered as one: phones, postcodes, ids with a leading zero, 1.234", () => {
  const { m, value } = asTextBook([
    ["Name", "Mobile", "Postcode", "Order", "Amount", "Ref"],
    ["Ann", "0612345678", "1012 AB", "000123", 4, "0071"],
    ["Bo", "0687654321", "01234", "000124", 5, "0072"],
    ["Cy", "+31 6 1234 5678", "2511", "10023", "1.234", "0073"],
    ["Di", "06 1234 5678", "3011", "10024", "1,234", "0074"],
  ]);
  const said = findIssues(m, "s1", value);
  assert.deepEqual(said.filter((x) => x.kind === "text"), [], JSON.stringify(said.map((x) => x.text)));
  // 1.234 and 1,234 with nothing in the column to say which mark is the decimal one: a question, both ways, on those two only
  const two = said.find((x) => x.kind === "twoways");
  assert.deepEqual(two.cells, ["E4", "E5"]);
  assert.deepEqual(two.choices.map((c) => c.label), ["Read as thousands", "Read as decimals"]);
  const as = (k) => { const b = asTextBook([["Name", "Amount"], ["Ann", 4], ["Bo", 5], ["Cy", "1.234"], ["Di", "1,234"]]); applySheetOps(b.m, findIssues(b.m, "s1", b.value).find((x) => x.kind === "twoways").choices[k].ops); return [b.m.sheets.s1.cells.B4.v, b.m.sheets.s1.cells.B5.v]; };
  assert.deepEqual(as(0), [1234, 1234]);
  assert.deepEqual(as(1), [1.234, 1.234]);
});

test("numbers kept as text are read the way their column writes them, so no column is left half numbers", () => {
  // an Excel file holding prices as text: an English column, a Dutch column and percentages written both ways
  const { m, value } = asTextBook([
    ["Item", "Price", "Prijs", "Korting"],
    ["Pen", "19.95", "1.234,56", "12.5%"],
    ["Ink", "5.00", "0,99", "5%"],
    ["Pad", "1,234.50", "2.000", "12,5%"],
    ["Box", "1.234", "1.234", "0,5%"],
  ]);
  const said = findIssues(m, "s1", value);
  assert.equal(said.find((x) => x.kind === "twoways"), undefined, "every column says which mark is the decimal one");
  applySheetOps(m, said.find((x) => x.kind === "text").ops);
  const c = m.sheets.s1.cells, col = (k) => [2, 3, 4, 5].map((r) => c[k + r].v);
  assert.deepEqual(col("B"), [19.95, 5, 1234.5, 1.234]);
  assert.deepEqual(col("C"), [1234.56, 0.99, 2000, 1234]);
  assert.deepEqual(col("D"), [0.125, 0.05, 0.125, 0.005]);
});

test("a typed total that a fix changes, or leaves wrong, is asked about first, in the cells' own format", () => {
  // a typed total that's off: Make it a sum changes what it says
  const wrong = book([["Shop", "Month", "Sales"], ["a", "Jan", 1200], ["b", "Feb", 1350], ["c", "Mar", 980], ["Total", "", 3500]]);
  const t = findIssues(wrong.m, "s1", wrong.value).find((x) => x.kind === "total");
  assert.equal(t.warn, "“Total” (C5) goes from 3500 to 3530");
  const right = book([["Shop", "Month", "Sales"], ["a", "Jan", 1200], ["b", "Feb", 1350], ["c", "Mar", 980], ["Total", "", 3530]]);
  assert.equal(findIssues(right.m, "s1", right.value).find((x) => x.kind === "total").warn, undefined);
  // a repeated row the typed total counts: removing it leaves the total saying the old sum
  const rep = book([["Shop", "Month", "Sales"], ["North", "Jan", 800], ["South", "Jan", 400], ["North", "Jan", 800], ["Total", "", 2000]]);
  assert.match(findIssues(rep.m, "s1", rep.value).find((x) => x.kind === "repeats").warn, /“Total” \(C5\) is typed, so it will still say 2000 while the rows above add up to 1200/);
  // percentages say so
  const pct = book([["Part", "Kind", "Share"], ["A", "x", 0.2], ["B", "y", 0.17], ["Total", "", 1]], [{ op: "cells.format", range: "C2:C4", fmt: "0%" }]);
  assert.match(findIssues(pct.m, "s1", pct.value).find((x) => x.kind === "total").text, /add up to 37%, it says 100%/);
});

test("a column of numbers all kept as text is offered, unless it is named as codes", () => {
  const cost = asTextBook([["Item", "Cost"], ["Pen", "40"], ["Tape", "12.5"], ["Ink", "9"]]);
  const t = findIssues(cost.m, "s1", cost.value).find((x) => x.kind === "text");
  assert.equal(t?.cells.length, 3);
  const codes = asTextBook([["Item", "Item code"], ["Pen", "40"], ["Tape", "125"], ["Ink", "9"]]);
  assert.equal(findIssues(codes.m, "s1", codes.value).find((x) => x.kind === "text"), undefined);
});

test("a date kept as text that could be either day first or month first is never turned into a day", () => {
  const { m, value } = asTextBook([["Day", "Amount"], ["03-04-2026", 4], ["13-04-2026", 5], ["05-06-2026", 6]]);
  m.sheets.s1.cells.A3 = { v: 46125, fmt: "dd-mm-yyyy" };      // one real date in the column
  const e = createEngine(m), t = findIssues(m, "s1", (r, c) => e.value("s1", r, c)).find((x) => x.kind === "text");
  assert.ok(!t || !t.cells.some((a) => a === "A2" || a === "A4"), JSON.stringify(t?.cells));
  void value;
});

test("Split into columns keeps a phone number, a postcode and an id as they are", () => {
  const { m, value } = asTextBook([["Ann;0612345678;1012 AB;000123;1.234"], ["Bo;0687654321;2511 CD;000124;7"]]);
  const p = splitPlan(m, "s1", { r1: 0, c1: 0, r2: 1, c2: 0 }, value);
  applySheetOps(m, p.ops);
  const c = m.sheets.s1.cells;
  assert.deepEqual([c.B1.v, c.C1.v, c.D1.v, c.E1.v, c.E2.v], ["0612345678", "1012 AB", "000123", "1.234", 7]);
});

test("taking spaces off never makes a number, a date or a formula of words", () => {
  const { m, value } = asTextBook([["Name", "Phone", "Note"], [" Ann", " 0612345678 ", "=1+1 "], ["Bo", "12.5 ", " 03-04-2026"]]);
  const t = findIssues(m, "s1", value).find((x) => x.kind === "spaces");
  applySheetOps(m, t.ops);
  const c = m.sheets.s1.cells;
  assert.deepEqual([c.A2.v, c.B2.v, c.C2.v, c.B3.v, c.C3.v, c.C2.f], ["Ann", "0612345678", "=1+1", "12.5", "03-04-2026", undefined]);
});

test("Split at spaces keeps a postcode's figures as words, also where no part has a leading zero", () => {
  const { m, value } = asTextBook([["Ann Damstraat 1012 AB"], ["Bo Kade 3511 CD"], ["Cy Plein 9711 EF"], ["Di Laan 01234 GH"]]);
  const p = splitPlan(m, "s1", { r1: 0, c1: 0, r2: 3, c2: 0 }, value, " ");
  applySheetOps(m, p.ops);
  const c = m.sheets.s1.cells;
  assert.deepEqual([c.C1.v, c.C2.v, c.C3.v, c.C4.v], ["1012", "3511", "9711", "01234"]);
  // a column of plain counts still becomes numbers
  const n = asTextBook([["Pens 12"], ["Ink 3"]]);
  applySheetOps(n.m, splitPlan(n.m, "s1", { r1: 0, c1: 0, r2: 1, c2: 0 }, n.value, " ").ops);
  assert.deepEqual([n.m.sheets.s1.cells.B1.v, n.m.sheets.s1.cells.B2.v], [12, 3]);
});

test("names written another way than the rest of their column: capitals, and a short form that only one name starts with; asked first", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, MESSY_OPS.map((o) => ({ sheet: "s1", ...o })).concat([{ op: "cells.set", sheet: "s1", at: "B8", values: [["W."]] }]));
  const e = createEngine(m), x = findIssues(m, "s1", (r, c) => e.value("s1", r, c)).find((i) => i.kind === "names");
  assert.deepEqual(x.ops.map((o) => [o.at, o.values[0][0]]), [["B8", "West"], ["B13", "North"], ["B21", "East"], ["B26", "West"]]);
  assert.match(x.text, /^4 names are written another way than the rest of their column \(“W\.” for West, “north” for North, “east” for East…\), so they count apart$/);
  assert.equal(x.warn, "“W.” (B8) becomes West, “north” (B13) becomes North, “east” (B21) becomes East, and 1 more");
  // the names and notes of the same sheet, which differ for real, are left alone
  assert.ok(x.ops.every((o) => o.at.startsWith("B")));
});

test("free text and names that only start alike are no names written two ways", () => {
  const { m, value } = book([["City", "Note"], ["Utrecht", "call back"], ["Utrecht", "Call back"], ["Uden", "sent"], ["Ulft", "Sent twice"], ["Ulft", "paid"]]);
  assert.deepEqual(findIssues(m, "s1", value).filter((x) => x.kind === "names").map((x) => x.cells), []);
});

test("a date kept as text in a column of dates is read as its column writes days, and asked first", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, MESSY_OPS.map((o) => ({ sheet: "s1", ...o })));
  const e = createEngine(m), x = findIssues(m, "s1", (r, c) => e.value("s1", r, c)).find((i) => i.kind === "dates");
  assert.equal(x.text, "A date is kept as text (“28-03-2026”), so it falls in no month");
  assert.equal(x.warn, "“28-03-2026” (A15) becomes 3/28/2026");
  applySheetOps(m, x.ops);
  assert.equal(createEngine(m).show("s1", 14, 0).text, "3/28/2026");
});

test("amounts kept as text among numbers, with a currency or in brackets as negative ones, are all offered; a phone in brackets still isn't", () => {
  const text = { B3: "€ 9.00", B4: "(27.96)", B5: "EUR 12.50", B6: "€ -2,835.00", B7: "77.70" };
  const { m } = book([["Item", "Amount", "Desk"], ...["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m"].map((x, i) => [x, 10 + i, i])]);
  for (const [a, v] of Object.entries(text)) m.sheets.s1.cells[a] = { v };
  m.sheets.s1.cells.C4 = { v: "(020) 1234567" }; m.sheets.s1.cells.C5 = { v: "12" };
  const e = createEngine(m), said = findIssues(m, "s1", (r, c) => e.value("s1", r, c));
  assert.deepEqual(said.map((x) => [x.kind, x.cells]), [["text", Object.keys(text)]]);
  fix(m, said[0].ops);
  assert.deepEqual(Object.keys(text).map((a) => m.sheets.s1.cells[a].v), [9, -27.96, 12.5, -2835, 77.7]);
});
