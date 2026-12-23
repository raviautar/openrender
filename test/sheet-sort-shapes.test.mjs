// Sort on small, ordinary sheets of every shape, the way the menu does it (planSort, viewer/sheet-sort.js), against what a
// person expects: a list is sorted, never refused; names, titles, empty rows and totals stay where they are; when a row
// may be names, a heading or a note, it stays and the person is told, and one click (include) sorts it too. Made-up sheets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet, regionAround } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { planSort } from "../viewer/sheet-sort.js";

const B = { b: true };
// rows of values, sorted by column `by` from the cell at (r, c) as a right-click there does
function sorted(rows, { by = 0, desc = false, at = [1, 0], bold = [], include = false, block } = {}) {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: rows }, ...bold.map((a) => ({ op: "cells.format", range: a, style: B }))]);
  const engine = createEngine(m), value = (r, c) => engine.value("s1", r, c);
  const g = block || regionAround(m.sheets.s1, at[0], at[1]);
  const plan = planSort(m, "s1", g, by, desc, { value, include });
  if (plan.danger) return { danger: plan.danger };
  if (plan.ops.length) { applySheetOps(m, plan.ops, { engine }); engine.rebuild(); }
  const out = [], w = Math.max(...rows.map((x) => x.length));
  for (let r = 0; r < rows.length; r++) { const line = []; for (let c = 0; c < w; c++) line.push(engine.value("s1", r, c) ?? ""); out.push(line.join("|").replace(/\|+$/, "")); }
  return { rows: out, asks: plan.stays.filter((s) => s.unsure).map((s) => `${s.r + 1} ${s.why}`) };
}

const TASKS = [["Task", "Owner", "Due"], ["Write", "Sam", 3], ["Call vet"], ["Buy paint", "Ana", 1], ["Order cake"], ["Book room", "Lee", 2]];
// [name, rows, options, rows after, rows asked about]
const CASES = [
  ["a one-column list of words: its first word may be a heading, so it stays and is asked about", [["Pear"], ["Apple"], ["Fig"], ["Kiwi"]], {}, ["Pear", "Apple", "Fig", "Kiwi"], ["1 names"]],
  ["a one-column list of words, its first word sorted too", [["Pear"], ["Apple"], ["Fig"], ["Kiwi"]], { include: true }, ["Apple", "Fig", "Kiwi", "Pear"], []],
  ["a plain heading over a list of words stays on top, and is asked about (review 0a a)", [["Fruit"], ["Pear"], ["Apple"], ["Fig"]], {}, ["Fruit", "Apple", "Fig", "Pear"], ["1 names"]],
  ["the same, sorted Z to A", [["Fruit"], ["Pear"], ["Apple"], ["Fig"]], { desc: true }, ["Fruit", "Pear", "Fig", "Apple"], ["1 names"]],
  ["a one-column list with a bold name on top", [["Fruit"], ["Pear"], ["Apple"], ["Fig"]], { bold: ["A1"] }, ["Fruit", "Apple", "Fig", "Pear"], []],
  ["a one-column list of numbers", [[5], [3], [9], [1]], {}, ["1", "3", "5", "9"], []],
  ["a one-column list of numbers under a name", [["Score"], [5], [3], [9]], {}, ["Score", "3", "5", "9"], []],
  ["a task list where some tasks have no owner yet", TASKS, {}, ["Task|Owner|Due", "Book room|Lee|2", "Buy paint|Ana|1", "Call vet", "Order cake", "Write|Sam|3"], []],
  ["the same task list by due date, the ones without one last", TASKS, { by: 2 }, ["Task|Owner|Due", "Buy paint|Ana|1", "Book room|Lee|2", "Write|Sam|3", "Call vet", "Order cake"], []],
  ["a task without an owner first under the names", [["Task", "Owner", "Due"], ["Call vet"], ["Write", "Sam", 3], ["Buy paint", "Ana", 1]], {}, ["Task|Owner|Due", "Buy paint|Ana|1", "Call vet", "Write|Sam|3"], []],
  ["a task list with one long task name in the middle is sorted whole (review 0a b)",
    [["Task", "Owner", "Due"], ["Write", "Sam", 3], ["Phone the landlord about the broken heating"], ["Buy paint", "Ana", 1], ["Book room", "Lee", 2], ["Answer mail", "Bo", 4]], {},
    ["Task|Owner|Due", "Answer mail|Bo|4", "Book room|Lee|2", "Buy paint|Ana|1", "Phone the landlord about the broken heating", "Write|Sam|3"], []],
  ["a task list with an empty row: a lone task under the names and after the empty row is asked about, and sorted with one click (review 0a d)",
    [["Task", "Owner", "Due"], ["Call vet"], ["Write", "Sam", 3], ["Buy paint", "Ana", 1], [], ["Order cake"], ["Book room", "Lee", 2], ["Answer mail", "Bo", 4]], { include: true, block: { r1: 0, c1: 0, r2: 7, c2: 2 } },
    ["Task|Owner|Due", "Buy paint|Ana|1", "Call vet", "Write|Sam|3", "", "Answer mail|Bo|4", "Book room|Lee|2", "Order cake"], []],
  ["a lone task over a list without names stays and is asked about, as it may be a title (review 0a d, under the empty row)",
    [["Order cake"], ["Book room", "Lee", 2], ["Answer mail", "Bo", 4]], { at: [1, 0] }, ["Order cake", "Answer mail|Bo|4", "Book room|Lee|2"], ["1 title"]],
  ["the same, with one click on sort that row too", [["Order cake"], ["Book room", "Lee", 2], ["Answer mail", "Bo", 4]], { at: [1, 0], include: true }, ["Answer mail|Bo|4", "Book room|Lee|2", "Order cake"], []],
  ["a vendor called Total Wine with no cost yet", [["Vendor", "Item", "Cost"], ["Zed", "Tape", 1], ["Total Wine", "Wine"], ["Bolt", "Nuts", 2], ["Acme", "Pens", 4]], {},
    ["Vendor|Item|Cost", "Acme|Pens|4", "Bolt|Nuts|2", "Total Wine|Wine", "Zed|Tape|1"], []],
  ["a company called Total Energies with an amount", [["Client", "Amount"], ["Zed", 10], ["Total Energies", 30], ["Acme", 20]], { by: 1, desc: true },
    ["Client|Amount", "Total Energies|30", "Acme|20", "Zed|10"], []],
  ["a total row under the data", [["Item", "Cost"], ["b", 20], ["c", 30], ["a", 10], ["Total", "=SUM(B2:B4)"]], {}, ["Item|Cost", "a|10", "b|20", "c|30", "Total|60"], []],
  ["one row of data and a total, Z to A: the total stays under it and keeps its value (review 0a c)", [["Item", "Cost"], ["Shirts", 120], ["Total", "=SUM(B2:B2)"]], { desc: true },
    ["Item|Cost", "Shirts|120", "Total|120"], []],
  ["a total typed as a number, not a formula", [["Item", "Cost"], ["b", 20], ["a", 10], ["Total", 30]], {}, ["Item|Cost", "a|10", "b|20", "Total|30"], []],
  ["a title line over the names", [["Shop orders, March"], ["Shop", "Amount"], ["Leiden", 80], ["Utrecht", 120], ["Delft", 45]], { at: [2, 0] },
    ["Shop orders, March", "Shop|Amount", "Delft|45", "Leiden|80", "Utrecht|120"], []],
  ["two regions with subtotals and a grand total", [["Region", "Rep", "Sales"], ["North", "Bo", 180], ["North", "Ann", 120], ["North total", "", "=SUM(C2:C3)"], ["South", "Dirk", 250], ["South", "Cees", 150], ["South total", "", "=SUM(C5:C6)"], ["Grand total", "", "=C4+C7"]], { by: 1 },
    ["Region|Rep|Sales", "North|Ann|120", "North|Bo|180", "North total||300", "South|Cees|150", "South|Dirk|250", "South total||400", "Grand total||700"], []],
  ["groups under headings, an empty row between them", [["Name", "Age"], ["Team A"], ["Zoe", 30], ["Max", 25], [], ["Team B"], ["Yan", 41], ["Ali", 33]], { block: { r1: 0, c1: 0, r2: 7, c2: 1 } },
    ["Name|Age", "Team A", "Max|25", "Zoe|30", "", "Team B", "Ali|33", "Yan|41"], ["2 heading", "6 heading"]],
  ["a note under the table after an empty row", [["Region", "Sales"], ["West", 10], ["East", 30], [], ["Checked by hand in March"]], { block: { r1: 0, c1: 0, r2: 4, c2: 1 } },
    ["Region|Sales", "East|30", "West|10", "", "Checked by hand in March"], []],
  ["a sentence right under the table stays and is asked about", [["Region", "Sales"], ["West", 10], ["East", 30], ["All amounts are in euros, without VAT"]], {},
    ["Region|Sales", "East|30", "West|10", "All amounts are in euros, without VAT"], ["4 note"]],
  ["two columns of numbers and no names", [[3, 30], [1, 10], [2, 20]], { at: [0, 0] }, ["1|10", "2|20", "3|30"], []],
  ["the same value twice keeps its rows in their order", [["Name", "Score"], ["Ann", 5], ["Bo", 3], ["Cy", 5], ["Di", 1]], { by: 1 }, ["Name|Score", "Di|1", "Bo|3", "Ann|5", "Cy|5"], []],
  ["one row of data under its names", [["Name", "Score"], ["Ann", 5]], {}, ["Name|Score", "Ann|5"], []],
  ["a running balance is never sorted apart", [["Day", "In", "Balance"], ["Tue", 5, "=B2"], ["Mon", 3, "=C2+B3"], ["Wed", 2, "=C3+B4"]], {},
    ["Day|In|Balance", "Tue|5|5", "Mon|3|8", "Wed|2|10"], []],
  ["a row a formula elsewhere points at stays where it is", [["Name", "Score", ""], ["Cy", 7, ""], ["Ann", 5, "=B2"], ["Bo", 3, ""]], {},
    ["Name|Score", "Cy|7", "Ann|5|7", "Bo|3"], []],
];

for (const [name, rows, o, want, asks] of CASES) test(`sort: ${name}`, () => {
  const got = sorted(rows, o);
  assert.equal(got.danger, undefined, JSON.stringify(got.danger));
  assert.deepEqual(got.rows, want);
  assert.deepEqual(got.asks, asks);
});

test("sort: names over words, which may be data too, stay; one click sorts them in", () => {
  const rows = [["Name", "City"], ["Joe", "Utrecht"], ["Anna", "Leiden"], ["Bas", "Delft"]];
  assert.deepEqual(sorted(rows), { rows: ["Name|City", "Anna|Leiden", "Bas|Delft", "Joe|Utrecht"], asks: ["1 names"] });
  assert.deepEqual(sorted(rows, { include: true }).rows, ["Anna|Leiden", "Bas|Delft", "Joe|Utrecht", "Name|City"]);
});

test("sort: a selected range that would change a total is not sorted, and the total is named by its label", async () => {
  const { dryRun } = await import("../viewer/sheet-sort.js");
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Item", "Cost"], ["Shirts", 120], ["Total", "=SUM(B2:B2)"]] }]);
  assert.deepEqual(dryRun(m, "s1", { r1: 1, c1: 0, r2: 2, c2: 1 }, [[1, 2]], [{ op: "sort", range: "A2:B3", header: false, by: [{ col: "A", desc: true }] }]), [{ at: "“Total”", was: 120, now: 0 }]);
});

test("a total beside the block, across an empty column, doesn't keep its row of the block from being sorted (a phone's column sort)", () => {
  const rows = [["Item", "Amount", "", "Total"], ["Market", 5, "", "=SUM(B2:B5)"], ["Rent", 950], ["Gym", 79], ["Train", 26]];
  const r = sorted(rows, { by: 1, desc: true, block: { r1: 0, c1: 0, r2: 4, c2: 1 } });
  assert.deepEqual(r.rows, ["Item|Amount||Total", "Rent|950||1060", "Gym|79", "Train|26", "Market|5"]);
  // the total inside the block's columns is a total of it, and stays
  const t = sorted([["Item", "Amount"], ["Rent", 950], ["Gym", 79], ["Market", 5], ["Total", "=SUM(B2:B4)"]], { by: 1 });
  assert.deepEqual(t.rows, ["Item|Amount", "Market|5", "Gym|79", "Rent|950", "Total|1034"]);
});
