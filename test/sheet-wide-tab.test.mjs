// A year overview wider than the view: its first column, the names of its rows, stays put while the rest scrolls (until
// somebody says how its columns freeze), and a tab whose charts are all out of view has a chip that goes to them.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, $, sleep, until } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

after(() => setTimeout(() => process.exit(), 50));
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const year = [["Category", ...MONTHS, "Year"], ...["Rent", "Groceries", "Energy", "Phone"].map((n, i) => [n, ...MONTHS.map(() => 100 + i), `=SUM(B${i + 2}:M${i + 2})`])];

test("a tab wider than the view keeps its column of names in view; a freeze somebody sets (none too) is kept", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: year }]);
  const { grid } = hooks.X;
  try {
    assert.equal(grid.layout().fc, 1);
    // rows frozen: the columns still have no word, so the names stay
    hooks.X.apply([{ op: "freeze", rows: 1 }]);
    await sleep(20);
    assert.equal(hooks.X.G.sheet().frozen.colsSet, undefined);
    assert.equal(grid.layout().fc, 1);
    assert.equal(grid.layout().fr, 1);
    // "No frozen columns": none
    hooks.X.apply([{ op: "freeze", cols: 0 }]);
    await sleep(20);
    assert.equal(grid.layout().fc, 0);
  } finally { await p.stop(); }
});

test("a narrow tab, or one whose first column holds numbers, has nothing held", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Category", "Jan"], ["Rent", 1], ["Phone", 2], ["Car", 3]] }]);
  try { assert.equal(hooks.X.grid.layout().fc, 0); } finally { await p.stop(); }
  const q = await openSheet([{ op: "cells.set", at: "A1", values: year.map((r, i) => (i ? [i, ...r.slice(1)] : r)) }]);
  try { assert.equal(hooks.X.grid.layout().fc, 0); } finally { await q.stop(); }
});

test("a tab whose chart is out of view has a chip at the top that goes to it", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Region", "Sales"], ["North", 10], ["South", 20]] }]);
  try {
    hooks.X.side.addChart("bar", { r1: 0, c1: 0, r2: 2, c2: 1 });
    await until(async () => ((await p.model()).sheets.s1.charts || []).length === 1, 5000);
    const id = hooks.X.G.sheet().charts[0].id;
    hooks.X.apply([{ op: "chart.update", chart: id, at: "AD40" }]);
    await sleep(50);
    const chip = $(".sx-chartchip");
    assert.ok(chip && !chip.hidden, "a chip");
    assert.match(chip.textContent, /1 chart/);
    chip.dispatchEvent({ type: "click", stopPropagation() {}, preventDefault() {} });
    await sleep(50);
    assert.ok(hooks.X.grid.scroller.scrollLeft > 0 && hooks.X.grid.scroller.scrollTop > 0, "scrolled to it");
    assert.ok(chip.hidden, "and the chip goes once it shows");
  } finally { await p.stop(); }
});
