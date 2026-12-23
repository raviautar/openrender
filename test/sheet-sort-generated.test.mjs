// Sort on 400 generated sheets (viewer/sheet-sort.js, as the menu does it): titles or not, names or not, one to four
// columns, empty cells and name-only rows, groups with empty rows between, subtotals, grand totals, totals typed in words,
// formulas on a row, running balances, a cell beside the table that reads one row. After every sort: each row is whole,
// none is lost or doubled, every formula in the book shows what it showed, and one undo gives back exactly the sheet. A
// list without formulas is always sorted whole, never refused. Made-up sheets, from a fixed seed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { addr, colName } from "../viewer/sheet-formula.js";
import { planSort } from "../viewer/sheet-sort.js";

let seed = 20261223;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const WORDS = ["Pear", "Apple", "Fig", "Kiwi", "Plum", "Lime", "North", "South", "Ada", "Bo", "Cy", "Write the long report for the board", "Call vet", "Total Wine", "Mug", "Tea tin"];

function generate() {
  const cols = 1 + Math.floor(rnd() * 4), rows = [], kinds = Array.from({ length: cols }, (_, k) => (k === 0 ? pick(["w", "w", "n"]) : pick(["w", "n", "n"])));
  const cell = (k) => (rnd() < 0.1 ? "" : kinds[k] === "w" ? pick(WORDS) : Math.floor(rnd() * 200) - 20);
  const title = cols > 1 && rnd() < 0.3, names = rnd() < 0.7;
  if (title) rows.push(["Made-up export"]);
  if (names) rows.push(Array.from({ length: cols }, (_, k) => ["Name", "Qty", "Price", "Amount"][k]));
  const groups = 1 + Math.floor(rnd() * 3), subtotal = cols > 1 && kinds.some((k, i) => i && k === "n") && rnd() < 0.5;
  const sums = [];
  for (let gi = 0; gi < groups; gi++) {
    if (gi) rows.push([]);
    if (groups > 1 && rnd() < 0.3) rows.push([`Group ${gi + 1}`]);
    const r1 = rows.length + 1, n = 1 + Math.floor(rnd() * 6);
    for (let i = 0; i < n; i++) rows.push(rnd() < 0.1 && cols > 1 ? [pick(WORDS)] : Array.from({ length: cols }, (_, k) => cell(k)));
    const r2 = rows.length;
    if (subtotal) {
      const k = kinds.findIndex((x, i) => i && x === "n"), line = Array(cols).fill("");
      line[0] = `Group ${gi + 1} total`; line[k] = `=SUM(${colName(k)}${r1}:${colName(k)}${r2})`;
      rows.push(line); sums.push(`${colName(k)}${rows.length}`);
    }
  }
  if (sums.length > 1) { const line = Array(cols).fill(""); line[0] = "Grand total"; line[kinds.findIndex((x, i) => i && x === "n")] = `=${sums.join("+")}`; rows.push(line); }
  else if (cols > 1 && rnd() < 0.2) { const line = Array(cols).fill(""); line[0] = "Total"; line[cols - 1] = 999; rows.push(line); }
  const first = (title ? 1 : 0) + (names ? 1 : 0);
  // a formula on its own row, a running balance, or a cell beside the table that reads one row
  const more = [];
  const extra = rnd();
  if (cols > 2 && extra < 0.2) for (let r = first + 1; r <= rows.length; r++) if (rows[r - 1].length === cols && typeof rows[r - 1][1] === "number" && typeof rows[r - 1][2] === "number") rows[r - 1][cols - 1] = `=B${r}*C${r}`;
  if (cols > 1 && extra >= 0.2 && extra < 0.3 && !subtotal) { const k = colName(cols - 1); for (let r = first + 2; r <= rows.length; r++) if (rows[r - 1].length === cols && rows[r - 2].length === cols) rows[r - 1][cols - 1] = `=${k}${r - 1}+1`; }
  if (extra >= 0.3 && extra < 0.4 && rows.length > first + 1) more.push({ op: "cells.set", at: `${colName(cols + 1)}1`, values: [[`=A${first + 1}`]] });
  return { rows, cols, more };
}

const shown = (e, s, r, c) => { const v = e.value(s, r, c); return v && typeof v === "object" ? JSON.stringify(v) : v ?? null; };
// every row of the block by what it holds and shows, as a sorted list; and every formula outside the block by its place
function picture(m, e, g) {
  const rows = [];
  for (let r = g.r1; r <= g.r2; r++) { const t = []; for (let c = g.c1; c <= g.c2; c++) { const cell = m.sheets.s1.cells[addr(r, c)]; t.push(cell?.f ? `=${shown(e, "s1", r, c)}` : JSON.stringify(cell?.v ?? null)); } rows.push(t.join("|")); }
  const outside = Object.entries(m.sheets.s1.cells).filter(([a, x]) => x.f && !(Number(a.replace(/\D+/g, "")) - 1 <= g.r2 && a.replace(/\d+/g, "").charCodeAt(0) - 65 <= g.c2)).map(([a]) => [a, shown(e, "s1", Number(a.replace(/\D+/g, "")) - 1, a.replace(/\d+/g, "").charCodeAt(0) - 65)]);
  return { rows: rows.slice().sort(), totals: outside };
}

test("sort on 400 generated sheets: rows whole, none lost or doubled, every formula the same, one undo back, lists always sorted", () => {
  let sorted = 0, refused = 0, asked = 0;
  for (let i = 0; i < 400; i++) {
    const { rows, cols, more } = generate();
    const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
    applySheetOps(m, [{ op: "cells.set", at: "A1", values: rows }, ...more]);
    const e = createEngine(m), g = { r1: 0, c1: 0, r2: rows.length - 1, c2: cols - 1 }, value = (r, c) => e.value("s1", r, c);
    const c = Math.floor(rnd() * cols), desc = rnd() < 0.5, include = rnd() < 0.5;
    const plan = planSort(m, "s1", g, c, desc, { value, include });
    const why = `sheet ${i}: ${JSON.stringify(rows)} more ${JSON.stringify(more)} by ${colName(c)} ${desc ? "desc" : "asc"} include ${include}`;
    if (plan.unsure) asked++;
    // a list with no formulas, empty rows or guesses is sorted whole
    const plain = !rows.some((r) => r.every((v) => v === "" || v == null) || r.some((v) => typeof v === "string" && v.startsWith("="))) && !more.length;
    if (plain && !plan.unsure) assert.ok(plan.runs.length === 1 || rows.length - (plan.stays.length) < 2, `a plain list is sorted whole: ${why} -> ${JSON.stringify(plan.runs)} ${JSON.stringify(plan.stays)}`);
    if (plan.danger) { refused++; assert.ok(!plain, `a plain list is never refused: ${why} ${JSON.stringify(plan.danger)}`); continue; }
    const before = JSON.parse(JSON.stringify(m.sheets.s1)), was = picture(m, e, g);
    const { undo } = applySheetOps(m, plan.ops, { engine: e });
    e.rebuild();
    const now = picture(m, e, g);
    assert.deepEqual(now.rows, was.rows, `each row whole, none lost or doubled, its formulas showing the same: ${why}`);
    assert.deepEqual(now.totals, was.totals, `every formula beside the block the same: ${why}`);
    applySheetOps(m, undo);
    assert.deepEqual(m.sheets.s1, before, `one undo gives back the sheet: ${why}`);
    if (plan.ops.length) sorted++;
  }
  assert.ok(sorted > 200, `${sorted} sorted`);
  assert.ok(refused < 20, `${refused} refused`);
});
