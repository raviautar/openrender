// Make chart from a cell in a list whose first column is a code for each row (an order number): by month where it has
// days, else by a column of few names; never a line through a hundred order numbers. And the name box of rows that lie apart.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, $, sleep } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

after(() => setTimeout(() => process.exit(), 50));
const KINDS = ["Hire", "Parts", "Repairs"], N = 60;
const list = (days) => [["Order no", ...(days ? ["Date"] : []), "Kind", "Pieces", "Amount"], ...Array.from({ length: N }, (_, i) => [`SO-${5001 + ((i * 7) % N)}`, ...(days ? [46023 + i * 3] : []), KINDS[i % 3], 1 + (i % 4), 10 + i]), ["Total", ...(days ? [""] : []), "", "", 60 * 10 + 1770]];
const make = async (values, ops = []) => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values }, ...ops]);
  try { hooks.X.side.addChart(null, { r1: 0, c1: 0, r2: values.length - 1, c2: values[0].length - 1 }, { whole: true }); await sleep(20); return hooks.X.G.sheet().charts[0]; } finally { await p.stop(); }
};

test("a list of orders: the amount by month, or by kind where it has no days", async () => {
  const a = await make(list(true), [{ op: "cells.format", range: "B2:B61", fmt: "yyyy-mm-dd" }]);
  assert.deepEqual([a.range, a.group, a.type], ["B1:B62,E1:E62", "month", "line"]);
  const twice = list(true); twice[9] = twice[8]; twice[30] = twice[29];
  assert.equal((await make(twice, [{ op: "cells.format", range: "B2:B61", fmt: "yyyy-mm-dd" }])).group, "month", "a few rows there twice");
  const b = await make(list(false));
  assert.deepEqual([b.range, b.group], ["B1:B62,D1:D62", "label"]);
});

test("a list that runs along days, weeks, months or years is drawn along them, whatever words stand beside", async () => {
  const D = { op: "cells.format", range: "A2:A400", fmt: "yyyy-mm-dd" }, of = (n, name, kinds) => [["When", "Kind", "Visits"], ...Array.from({ length: n }, (_, i) => [name(i), kinds[i % kinds.length], 10 + i])];
  const days = await make(of(100, (i) => 46023 + i, ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]), [D]);
  assert.deepEqual([days.range.startsWith("A1"), days.group], [true, "month"]);
  for (const [n, name] of [[50, (i) => 46023 + i], [52, (i) => `Week ${i + 1}`], [52, (i) => `2026-W${String(i + 1).padStart(2, "0")}`], [48, (i) => `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][i % 12]} ${2022 + Math.floor(i / 12)}`], [60, (i) => String(1960 + i)]]) {
    const c = await make(of(n, name, KINDS), typeof name(0) === "number" ? [D] : []);
    assert.equal(c.range.startsWith("A1"), true, `${name(0)}: ${c.range}`); assert.equal(c.group, undefined, name(0));
  }
});

test("a list of names, or a short one, is drawn as it is", async () => {
  const names = await make([["Town", "Kind", "Visits"], ...Array.from({ length: 50 }, (_, i) => [`Town ${"abcdefghij"[i % 10]}${"klmno"[i % 5]}${"pqrst"[Math.floor(i / 10)]}`, KINDS[i % 3], i])]);
  assert.equal(names.range.startsWith("A1"), true); assert.equal(names.group, undefined);
  const short = await make([["Order no", "Kind", "Amount"], ["SO-1", "Hire", 5], ["SO-2", "Parts", 9], ["SO-3", "Hire", 4]]);
  assert.equal(short.group, undefined);
});

test("rows that lie apart in an order of my own are named by the cell, not by a piece of them", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Item", "Amount"], ["a", 5], ["b", 9], ["c", 1], ["d", 7], ["e", 3]] }, { op: "table.add", range: "A1:B6", own: true }]);
  try {
    const X = hooks.X; X.mine.set(X.G.sheet().tables[0], { sort: [{ col: "B", desc: true }] }); await sleep(30);
    X.setSel(2, 1); X.setSel(1, 1, { extend: true }); await sleep(20);
    if ((X.G.sel.n || 1) > 1) assert.equal($(".sx-name").value, "B3"); else assert.fail(`one range: ${JSON.stringify(X.G.sel)}`);
  } finally { await p.stop(); }
});

test("a chart asked for on an empty cell: of the one list on the tab, there; with two lists it asks which", async () => {
  const costs = [["Month", "Rent", "Food"], ["January", 900, 310], ["February", 900, 280], ["March", 950, 345]];
  const ask = async (ops, at) => {
    const p = await openSheet([{ op: "cells.set", at: "A3", values: costs }, { op: "cells.set", at: "A1", values: [["Costs of 2026"]] }, ...ops]);
    try {
      const { X } = hooks;
      X.goTo(at); await sleep(20);
      X.menus.addChart("bar"); await sleep(30);
      return { charts: X.G.sheet().charts, said: $(".toasts").textContent };
    } finally { await p.stop(); }
  };
  const one = await ask([], "A12");
  assert.deepEqual(one.charts.map((c) => [c.range, c.at]), [["A3:C6", "A12"]]);
  assert.match((await ask([], "E1")).charts[0].at, /^E1$/, "beside it");
  const two = await ask([{ op: "cells.set", at: "H3", values: costs }], "A14");
  assert.equal(two.charts.length, 0);
  assert.match(two.said, /Select the numbers to chart first, or a cell in their list/);
});
