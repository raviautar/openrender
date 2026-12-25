// The filter window of a long list: a field to look for a value among tens of thousands, a condition with a day in it, and
// a table that goes on past an empty row, so that a filter is on all of its rows.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { typedTest, listOrder } from "../viewer/sheet-filter.js";
import { filterTest } from "../viewer/sheet-ops.js";
import { toSerial } from "../viewer/sheet-format.js";
import { openSheet, $, net, until, sleep, fire } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

after(() => setTimeout(() => process.exit(), 50));
const day = toSerial(2026, 3, 1);

test("a day typed as a condition is that day, whole, however it is written", () => {
  const holds = (f, v) => filterTest(f)(v, "");
  for (const s of ["2026-03-01", "1 March 2026", "3/1/2026"]) assert.equal(typedTest("gte", s, "", { days: true }).value, day, s);
  const on = typedTest("eq", "2026-03-01", "", { days: true, times: true });
  assert.ok(holds(on, day) && holds(on, day + 0.99) && !holds(on, day + 1));
  const till = typedTest("lte", "2026-03-01", "", { days: true, times: true }); assert.ok(holds(till, day + 0.6) && !holds(till, day + 1));
  const past = typedTest("gt", "2026-03-01", "", { days: true, times: true }); assert.ok(!holds(past, day + 0.6) && holds(past, day + 1));
  const two = typedTest("between", "2026-03-31", "2026-03-01", { days: true, times: true }); assert.ok(holds(two, day) && holds(two, day + 30.9) && !holds(two, day + 31));
  assert.equal(typedTest("gt", "soon", "", { days: true }), null);
  assert.deepEqual(typedTest("gt", "€ 1.234,50", "", { locale: "nl-NL" }), { op: "gt", value: 1234.5 }); assert.deepEqual(typedTest("eq", "Late", ""), { op: "eq", value: "Late" });
});

test("the window's list has amounts by how much they are and days as they come, not by their letters; words after them", async () => {
  assert.deepEqual(listOrder(new Map([["yes", "yes"], ["€ 1.018,47", 1018.47], ["", null], ["€ 120,00", 120], ["-€ 5,00", -5], ["-€ 10,00", -10], ["No", "No"]])), ["", "-€ 10,00", "-€ 5,00", "€ 120,00", "€ 1.018,47", "No", "yes"]);
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Day", "Fee"], [day + 31, 1018.47], [day, 120], [day + 61, 95.5], [day + 365, 1048.98]] }, { op: "cells.format", range: "A2:A5", fmt: "d mmm yyyy" }, { op: "cells.format", range: "B2:B5", fmt: "$#,##0.00" }]);
  const X = hooks.X;
  const list = (k) => { X.menus.filterColumn(X.G.sheet().tables[0], k); const d = $("dialog.sx-filter"), v = d.querySelectorAll(".sx-vals input").map((b) => b.parentNode.querySelector("span").textContent); d.remove(); return v; };
  X.setSel(1, 0); X.makeTable();
  assert.deepEqual(list(1), ["$95.50", "$120.00", "$1,018.47", "$1,048.98"]);
  assert.deepEqual(list(0), ["1 Mar 2026", "1 Apr 2026", "1 May 2026", "1 Mar 2027"]);
  await p.stop();
});

test("make table takes the rows after an empty one, the window finds one among many, and Enter shows it", async () => {
  const values = [["Order", "Date", "Amount"], ...Array.from({ length: 900 }, (_, i) => (i % 300 === 299 ? [null, null, null] : [`N${String(i).padStart(4, "0")}`, day + i, i]))];
  const p = await openSheet([{ op: "cells.set", at: "A1", values }, { op: "cells.format", range: "B2:B901", fmt: "yyyy-mm-dd" }]);
  const X = hooks.X, S = () => X.G.sheet();
  X.setSel(4, 0); X.makeTable();
  const t = S().tables[0];
  assert.match(t.range, /^A1:C90[01]$/);
  X.menus.filterColumn(t, 0);
  const d = $("dialog.sx-filter");
  assert.equal(d.querySelectorAll(".sx-vals input").length, 300); assert.match(d.querySelector(".sx-fsay").textContent, /The first 300 of 89\d/);
  const find = d.querySelector(".sx-ffind"); find.value = "N0777"; find.dispatchEvent({ type: "input" });
  assert.equal(d.querySelectorAll(".sx-vals input").length, 1);
  d.querySelector('.actions [value="yes"]').click();
  const mine = () => X.mine.seen(S().tables[0]).filters;
  await until(() => mine()?.A); assert.deepEqual(mine().A.values, ["N0777"]);
  // ticks by hand count for all: cleared, two found one after the other
  X.menus.filterColumn(S().tables[0], 0);
  const e = $("dialog.sx-filter"), f = e.querySelector(".sx-ffind");
  e.querySelector('[data-all="0"]').click();
  for (const w of ["N0001", "N0002"]) { f.value = w; f.dispatchEvent({ type: "input" }); const b = e.querySelector(".sx-vals input"); b.checked = true; e.dispatchEvent({ type: "change", target: b }); }
  e.querySelector('.actions [value="yes"]').click();
  await until(() => mine()?.A?.values.length === 2); assert.deepEqual(mine().A.values, ["N0001", "N0002"]);
  net.gate = null; fire("online"); await sleep(100); await p.stop();
});

test("a second condition with or in the window, for oneself and for everyone, and it is there when the window opens again", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Item", "Amount"], ["a", 5], ["b", 50], ["c", 500], ["d", null]] }, { op: "table.add", range: "A1:B5", own: true }]);
  const X = hooks.X, t = () => X.G.sheet().tables[0], d = () => $("dialog.sx-filter"), yes = () => d().querySelector('.actions [value="yes"]').click();
  const shows = (f) => [5, 50, 500, null].filter((v) => filterTest(f)(v, String(v ?? "")));
  try {
    X.menus.filterColumn(t(), 1);
    d().querySelector('[data-t="cond"]').click();
    d().querySelector("[data-or]").click();
    const rows = () => [...d().querySelectorAll(".sx-ftest")];
    assert.equal(rows().length, 2);
    for (const [i, op, v] of [[0, "gt", "100"], [1, "lt", "10"]]) { rows()[i].querySelector("select").value = op; rows()[i].querySelector(".v1").value = v; }
    yes();
    const mine = () => X.mine.seen(t()).filters?.B;
    await until(mine);
    assert.deepEqual(mine(), { op: "either", tests: [{ op: "gt", value: 100 }, { op: "lt", value: 10 }] });
    assert.deepEqual(shows(mine()), [5, 500]);
    X.menus.filterColumn(t(), 1);
    assert.deepEqual(rows().map((r) => r.querySelector(".v1").getAttribute("value")), ["100", "10"]);
    d().querySelector('.actions [value="no"]').click();
    // an agent's, or everyone's: the same through an op, and a file keeps it
    const r = await p.post(`${p.at}/ops`, { ops: [{ op: "filter.set", table: t().id, col: "B", test: "either", tests: [{ test: "gt", value: 100 }, { op: "empty" }] }] });
    assert.ok(!r.error, JSON.stringify(r));
    const kept = (await p.model()).sheets.s1.tables[0].filters["1"];
    assert.deepEqual(shows(kept), [500, null]);
    assert.match((await p.post(`${p.at}/ops`, { ops: [{ op: "filter.set", table: t().id, col: "B", test: "either", tests: [{ test: "gt", value: 100 }] }] })).error, /either takes tests/);
  } finally { await p.stop(); }
});
