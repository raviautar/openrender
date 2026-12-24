// What someone changed in an Excel file of a sheet, taken into the sheet as it is now (viewer/sheet-back.js): their cells,
// a column they put in between two (put in here too), a tab they added; a cell changed here too since it went out is
// said first; taking only the cells picked. Made-up figures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { takeOps } from "../viewer/sheet-back.js";
import { compareValues } from "../viewer/sheet-compare.js";
import { applySheetOps, normalizeBook, normalizeSheet } from "../viewer/sheet-ops.js";

const book = (tabs) => { const b = normalizeBook({ sheets: Object.keys(tabs).map((name, i) => ({ id: `s${i + 1}`, name })) }); const sheets = {}; b.sheets.forEach((s) => { sheets[s.id] = normalizeSheet({ cells: tabs[s.name] }); }); return { book: b, sheets }; };
const grid = (rows) => { const o = {}; rows.forEach((row, r) => row.forEach((v, c) => { if (v != null) o[String.fromCharCode(65 + c) + (r + 1)] = { v }; })); return o; };
const values = (m, sid = "s1") => { const S = m.sheets[sid], out = []; for (const [a, c] of Object.entries(S.cells)) if (c.v != null) out.push(`${a}=${c.v}`); return out.sort(); };

const sent = book({ Bank: grid([["Date", "Who", "Amount"], ["Jan 2", "CardPay", 512.4], ["Jan 2", "Bakery", -164.2], ["Jan 5", "Energy", -612.4]]) });
// theirs: the bakery fixed, a column put in between Who and Amount, a tab added
const file = book({ Bank: grid([["Date", "Who", "Code", "Amount"], ["Jan 2", "CardPay", "H", 512.4], ["Jan 2", "Bakery", "L", -146.2], ["Jan 5", "Energy", "H", -612.4]]), Notes: grid([["Check March"]]) });
file.sheets.s2 && (file.book.sheets[1].id = "s9", file.sheets.s9 = file.sheets.s2, delete file.sheets.s2);

test("take all: their cell, their column in its place, their tab; one batch", () => {
  const live = JSON.parse(JSON.stringify(sent));
  const cmp = compareValues(sent, file), r = takeOps(cmp, file, live);
  assert.deepEqual([r.cells, r.lines, r.tabs, r.clash], [5, 1, 1, []]);
  applySheetOps(live, r.ops);
  assert.deepEqual(values(live), values(file), "the tab as they have it");
  assert.equal(live.book.sheets[1].name, "Notes");
});

test("his own change since it went out is kept, and one of theirs over it is said", () => {
  const live = JSON.parse(JSON.stringify(sent));
  live.sheets.s1.cells.C2 = { v: 515.4 };          // his, since: theirs didn't touch it
  live.sheets.s1.cells.C3 = { v: -160 };           // his, since: theirs changed it too
  const cmp = compareValues(sent, file), r = takeOps(cmp, file, live);
  assert.deepEqual(r.clash, ["C3 on “Bank”"]);
  applySheetOps(live, r.ops);
  assert.equal(live.sheets.s1.cells.D2.v, 515.4, "his figure, in its column moved one along");
  assert.equal(live.sheets.s1.cells.D3.v, -146.2);
});

test("take these: only the cells picked; their column only when a cell of it is picked", () => {
  const live = JSON.parse(JSON.stringify(sent));
  const cmp = compareValues(sent, file);
  const only = takeOps(cmp, file, live, (sid, r, c) => sid === "s1" && r === 2 && c === 3);
  assert.deepEqual([only.cells, only.lines, only.tabs], [1, 0, 0]);
  applySheetOps(live, only.ops);
  assert.equal(live.sheets.s1.cells.C3.v, -146.2, "their figure, where it is here (no column put in)");
  assert.equal(live.sheets.s1.cells.D1, undefined);
});
