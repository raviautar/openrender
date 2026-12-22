// Sort on small, ordinary sheets of every shape, the way the menu does it (sortOps, viewer/sheet-lines.js), against what a
// person expects: a list is sorted, never refused; names, titles, empty rows, notes and totals stay where they are; when
// a row could be names or data, it is asked. Made-up sheets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet, regionAround } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { sortOps } from "../viewer/sheet-lines.js";

const B = { b: true };
// rows of values, sorted by column `by` from the cell at (r, c) as a right-click there does; names: the answer when asked
function sorted(rows, { by = 0, desc = false, at = [1, 0], bold = [], names, more = [], block } = {}) {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: rows }, ...bold.map((a) => ({ op: "cells.format", range: a, style: B })), ...more]);
  const engine = createEngine(m), value = (r, c) => engine.value("s1", r, c);
  const g = block || regionAround(m.sheets.s1, at[0], at[1]);
  let plan = sortOps(m.sheets.s1, g, value, by, desc, names);
  if (plan.ask != null) return { ask: plan.ask };
  if (plan.ops.length) { applySheetOps(m, plan.ops, { engine }); engine.rebuild(); }
  const out = [];
  for (let r = 0; r < rows.length; r++) { const line = []; for (let c = 0; c < Math.max(...rows.map((x) => x.length)); c++) { const v = engine.value("s1", r, c); line.push(v ?? ""); } out.push(line.join("|").replace(/\|+$/, "")); }
  return { rows: out, runs: plan.runs };
}

const CASES = [
  ["a one-column list of words", [["Pear"], ["Apple"], ["Fig"], ["Kiwi"]], {}, ["Apple", "Fig", "Kiwi", "Pear"]],
  ["a one-column list with a bold name on top", [["Fruit"], ["Pear"], ["Apple"], ["Fig"]], { bold: ["A1"] }, ["Fruit", "Apple", "Fig", "Pear"]],
  ["a one-column list of numbers", [[5], [3], [9], [1]], {}, ["1", "3", "5", "9"]],
  ["a one-column list of numbers under a name", [["Score"], [5], [3], [9]], {}, ["Score", "3", "5", "9"]],
  ["a task list where some tasks have no owner yet", [["Task", "Owner", "Due"], ["Write", "Sam", 3], ["Call vet"], ["Buy paint", "Ana", 1], ["Order cake"], ["Book room", "Lee", 2]], {},
    ["Task|Owner|Due", "Book room|Lee|2", "Buy paint|Ana|1", "Call vet", "Order cake", "Write|Sam|3"]],
  ["the same task list by due date, the ones without one last", [["Task", "Owner", "Due"], ["Write", "Sam", 3], ["Call vet"], ["Buy paint", "Ana", 1], ["Order cake"], ["Book room", "Lee", 2]], { by: 2 },
    ["Task|Owner|Due", "Buy paint|Ana|1", "Book room|Lee|2", "Write|Sam|3", "Call vet", "Order cake"]],
  ["a task without an owner first under the names", [["Task", "Owner", "Due"], ["Call vet"], ["Write", "Sam", 3], ["Buy paint", "Ana", 1]], {},
    ["Task|Owner|Due", "Buy paint|Ana|1", "Call vet", "Write|Sam|3"]],
  ["a vendor called Total Wine with no cost yet", [["Vendor", "Item", "Cost"], ["Zed", "Tape", 1], ["Total Wine", "Wine"], ["Bolt", "Nuts", 2], ["Acme", "Pens", 4]], {},
    ["Vendor|Item|Cost", "Acme|Pens|4", "Bolt|Nuts|2", "Total Wine|Wine", "Zed|Tape|1"]],
  ["a company called Total Energies with an amount", [["Client", "Amount"], ["Zed", 10], ["Total Energies", 30], ["Acme", 20]], { by: 1, desc: true },
    ["Client|Amount", "Total Energies|30", "Acme|20", "Zed|10"]],
  ["a total row under the data", [["Item", "Cost"], ["b", 20], ["c", 30], ["a", 10], ["Total", "=SUM(B2:B4)"]], {},
    ["Item|Cost", "a|10", "b|20", "c|30", "Total|60"]],
  ["a total typed as a number, not a formula", [["Item", "Cost"], ["b", 20], ["a", 10], ["Total", "", ""], ["", ""]].slice(0, 3).concat([["Total", 30]]), {},
    ["Item|Cost", "a|10", "b|20", "Total|30"]],
  ["a title line over the names", [["Shop orders, March"], ["Shop", "Amount"], ["Leiden", 80], ["Utrecht", 120], ["Delft", 45]], { at: [2, 0] },
    ["Shop orders, March", "Shop|Amount", "Delft|45", "Leiden|80", "Utrecht|120"]],
  ["two regions with subtotals and a grand total", [["Region", "Rep", "Sales"], ["North", "Bo", 180], ["North", "Ann", 120], ["North total", "", "=SUM(C2:C3)"], ["South", "Dirk", 250], ["South", "Cees", 150], ["South total", "", "=SUM(C5:C6)"], ["Grand total", "", "=C4+C7"]], { by: 1 },
    ["Region|Rep|Sales", "North|Ann|120", "North|Bo|180", "North total||300", "South|Cees|150", "South|Dirk|250", "South total||400", "Grand total||700"]],
  ["groups under headings, an empty row between them", [["Name", "Age"], ["Team A"], ["Zoe", 30], ["Max", 25], [], ["Team B"], ["Yan", 41], ["Ali", 33]], { block: { r1: 0, c1: 0, r2: 7, c2: 1 } },
    ["Name|Age", "Team A", "Max|25", "Zoe|30", "", "Team B", "Ali|33", "Yan|41"]],
  ["a note under the table after an empty row", [["Region", "Sales"], ["West", 10], ["East", 30], [], ["Checked by hand in March"]], { block: { r1: 0, c1: 0, r2: 4, c2: 1 } },
    ["Region|Sales", "East|30", "West|10", "", "Checked by hand in March"]],
  ["a sentence right under the table is a note", [["Region", "Sales"], ["West", 10], ["East", 30], ["All amounts are in euros, without VAT"]], {},
    ["Region|Sales", "East|30", "West|10", "All amounts are in euros, without VAT"]],
  ["two columns of numbers and no names", [[3, 30], [1, 10], [2, 20]], { at: [0, 0] }, ["1|10", "2|20", "3|30"]],
  ["numbers and words in the column sorted by", [["Code", "Name"], [10, "ten"], ["b", "bee"], [2, "two"], ["a", "ay"]], { names: true },      // asked first: names or data
    ["Code|Name", "2|two", "10|ten", "a|ay", "b|bee"]],
  ["the same value twice keeps its rows in their order", [["Name", "Score"], ["Ann", 5], ["Bo", 3], ["Cy", 5], ["Di", 1]], { by: 1 },
    ["Name|Score", "Di|1", "Bo|3", "Ann|5", "Cy|5"]],
  ["one row of data under its names", [["Name", "Score"], ["Ann", 5]], {}, ["Name|Score", "Ann|5"]],
];

for (const [name, rows, o, want] of CASES) test(`sort: ${name}`, () => assert.deepEqual(sorted(rows, o).rows, want));

test("sort: names over words, which may be data too, is asked; the answer is kept to", () => {
  const rows = [["Name", "City"], ["Joe", "Utrecht"], ["Anna", "Leiden"], ["Bas", "Delft"]];
  assert.deepEqual(sorted(rows), { ask: 0 });
  assert.deepEqual(sorted(rows, { names: true }).rows, ["Name|City", "Anna|Leiden", "Bas|Delft", "Joe|Utrecht"]);
  assert.deepEqual(sorted(rows, { names: false }).rows, ["Anna|Leiden", "Bas|Delft", "Joe|Utrecht", "Name|City"]);
});
