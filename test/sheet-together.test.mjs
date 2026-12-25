// Several people in a sheet at once, where what one did went to the wrong place, wasn't shown or wasn't said. Found by
// test/sheet-random.test.mjs; these are the shortest orders. Made-up names and amounts.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { openSheet, until, sleep, type } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

let srv, app;
before(async () => { srv = await startServer({ watch: false, browser: null }); app = srv.app; });
after(async () => { await srv?.stop(); setTimeout(() => process.exit(), 50); });       // (the page's own clocks)

const ROWS = [["Name", "Amount"], ["Rent", 100], ["Food", 30], ["Fuel", 50], ["Gym", 20], ["Books", 15]];
function sheet() {
  const id = app.store.create({ type: "sheet", title: "Together" }).id;
  app.sheets.ops(id, [{ op: "cells.set", at: "A1", values: ROWS }]);
  const { seq, run } = app.sheets.read(id), on = (by) => ({ seq, run, by: [by] });
  return { id, one: (ops) => app.sheets.ops(id, ops, { client: "one", batch: "a1", on: on("one") }), two: (ops) => app.sheets.ops(id, ops, { client: "two", batch: "b1", on: on("two") }) };
}
const rows = (id) => { const c = app.sheets.live(id).model.sheets.s1.cells; return [1, 2, 3, 4, 5, 6, 7, 8].map((r) => [c[`A${r}`]?.v, c[`B${r}`]?.v].filter((v) => v !== undefined).join(" ")); };

test("a row dragged twice, or put in and dragged, and sent as one: what another page typed meanwhile stands in its own row", () => {
  // Rent to the end, then Food one down: Fuel, Food, Gym, Books, Rent
  const a = sheet();
  a.one([{ op: "rows.move", sheet: "s1", at: 2, to: 7 }, { op: "rows.move", sheet: "s1", at: 2, to: 4 }]);
  a.two([{ op: "cells.set", sheet: "s1", at: "B4", values: [[55]] }, { op: "cells.set", sheet: "s1", at: "B2", values: [[110]] }, { op: "cells.set", sheet: "s1", at: "B6", values: [[16]] }]);
  assert.deepEqual(rows(a.id), ["Name Amount", "Fuel 55", "Food 30", "Gym 20", "Books 16", "Rent 110", "", ""]);
  // moved, Undo, Redo
  const b = sheet();
  b.one([{ op: "rows.move", sheet: "s1", at: 3, to: 5 }, { op: "undo.move", sheet: "s1", axis: "rows", at: 3, count: 1, to: 2 }, { op: "undo.move", sheet: "s1", axis: "rows", at: 2, count: 1, to: 4 }]);
  b.two([{ op: "cells.set", sheet: "s1", at: "B4", values: [[55]] }, { op: "cells.set", sheet: "s1", at: "B3", values: [[31]] }, { op: "cells.set", sheet: "s1", at: "B6", values: [[16]] }]);
  assert.deepEqual(rows(b.id), ["Name Amount", "Rent 100", "Fuel 55", "Food 31", "Gym 20", "Books 16", "", ""]);
  // a row put in and dragged down
  const c = sheet();
  c.one([{ op: "rows.insert", sheet: "s1", at: 3 }, { op: "cells.set", sheet: "s1", at: "A3", values: [["Phone", 9]] }, { op: "rows.move", sheet: "s1", at: 3, to: 6 }]);
  c.two([{ op: "cells.set", sheet: "s1", at: "B3", values: [[31]] }, { op: "cells.set", sheet: "s1", at: "B6", values: [[16]] }]);
  assert.deepEqual(rows(c.id), ["Name Amount", "Rent 100", "Food 31", "Fuel 50", "Phone 9", "Gym 20", "Books 16", ""]);
});

test("the last row dragged up and Undo while somebody puts a row in right under it: what is typed in it next stands in it", () => {
  for (const back of [{ op: "undo.move", sheet: "s1", axis: "rows", at: 1, count: 1, to: 6 }, { op: "rows.move", sheet: "s1", at: 2, to: 7 }]) for (const together of [true, false]) {
    const { id, one, two } = sheet();
    one([{ op: "rows.insert", sheet: "s1", at: 7 }, { op: "cells.set", sheet: "s1", at: "A7", values: [["Zoo", 5]] }]);
    const drag = [{ op: "rows.move", sheet: "s1", at: 6, to: 2 }, back], typed = [{ op: "cells.set", sheet: "s1", at: "B6", values: [[16]] }];
    if (together) two([...drag, ...typed]); else { two(drag); two(typed); }
    assert.deepEqual(rows(id).slice(5, 7).sort(), ["Books 16", "Zoo 5"], `${back.op}, ${together ? "one request" : "two"}`);
  }
});

test("a number typed over one somebody just put there is said, also when something else happened after it", () => {
  for (const [what, ops, at] of [["a row put in lower down", [{ op: "rows.insert", sheet: "s1", at: 6 }], "B3"], ["a row put in above", [{ op: "rows.insert", sheet: "s1", at: 2 }], "B4"], ["a column made wider", [{ op: "cols.resize", sheet: "s1", at: "D", size: 200 }], "B3"], ["a tab added", [{ op: "sheet.add", name: "New" }], "B3"]]) {
    const { id, two } = sheet();
    app.sheets.ops(id, [{ op: "cells.set", sheet: "s1", at: "B3", values: [[42]] }], { author: { name: "Agent", kind: "agent" }, client: "agent-1" });
    app.sheets.ops(id, ops, { author: { name: "Agent", kind: "agent" }, client: "agent-1" });
    assert.deepEqual(two([{ op: "cells.set", sheet: "s1", at: "B3", values: [[31]] }]).over?.map((o) => [o.cell, o.was, o.put?.v, o.by]), [[at, "42", 42, "Agent"]], what);
  }
  // The page's own edits before it, in one go: a tab named and named back, a column put in.
  const { id, two } = sheet();
  app.sheets.ops(id, [{ op: "cells.set", sheet: "s1", at: "B3", values: [[42]] }], { author: { name: "Agent", kind: "agent" }, client: "agent-1" });
  const { name } = app.sheets.read(id).book.sheets[0];
  two([{ op: "sheet.rename", sheet: "s1", name: "Costs" }, { op: "sheet.rename", sheet: "s1", name }, { op: "cols.insert", sheet: "s1", at: "D" }]);
  assert.deepEqual(two([{ op: "cells.set", sheet: "s1", at: "B3", values: [[31]] }]).over?.map((o) => [o.cell, o.was]), [["B3", "42"]]);
  // Typed over once more before it heard of it: said the first time only.
  assert.equal(two([{ op: "cells.set", sheet: "s1", at: "B3", values: [[32]] }]).over, undefined);
});

test("a cell typed in twice and the page closed before either went: the next visit sends both and says nothing of it", () => {
  const { id } = sheet(), { seq, run } = app.sheets.read(id), left = (v) => app.sheets.ops(id, [{ op: "cells.set", sheet: "s1", at: "B3", values: [[v]] }], { client: "tab-new", on: { seq, run, by: ["tab-gone"] } });
  assert.equal(left(31).over, undefined);
  assert.equal(left(32).over, undefined);
  // somebody else's in between is still said
  app.sheets.ops(id, [{ op: "cells.set", sheet: "s1", at: "B3", values: [[42]] }], { author: { name: "Agent", kind: "agent" }, client: "agent-1" });
  assert.deepEqual(left(33).over?.map((o) => [o.cell, o.was, o.by]), [["B3", "42", "Agent"]]);
});

test("a row put in and a number typed in one go: said for the cell it was typed over, not for the one that was there before", () => {
  const mine = [{ op: "rows.insert", sheet: "s1", at: 2 }];
  const a = sheet();
  a.one([{ op: "cells.set", sheet: "s1", at: "B3", values: [[42]] }]);                                       // Food
  assert.equal(a.two([...mine, { op: "cells.set", sheet: "s1", at: "B3", values: [[110]] }]).over, undefined);      // Rent, now in row 3
  const b = sheet();
  b.one([{ op: "cells.set", sheet: "s1", at: "B3", values: [[42]] }]);
  assert.deepEqual(b.two([...mine, { op: "cells.set", sheet: "s1", at: "B4", values: [[31]] }]).over?.map((o) => [o.cell, o.was]), [["B4", "42"]]);
});

test("a number typed over somebody's, and its row then moved or sorted in the same go: said where it is now; a row only sorted or moved: nothing to say", () => {
  const type = { op: "cells.set", sheet: "s1", at: "B2", values: [[110]] }, sort = { op: "sort", sheet: "s1", at: 1, c1: 0, c2: 1, order: [4, 1, 2, 3, 0] };      // Rent and Books change places
  for (const [what, ops, over] of [
    ["typed, then dragged", [type, { op: "rows.move", sheet: "s1", at: 2, to: 4 }], [["B3", "42"]]],
    ["typed, then a row put in above", [type, { op: "rows.insert", sheet: "s1", at: 2 }], [["B3", "42"]]],
    ["typed, then sorted", [type, sort], [["B6", "42"]]],
    ["dragged", [{ op: "rows.move", sheet: "s1", at: 2, to: 4 }], undefined],
    ["sorted", [sort], undefined],
  ]) {
    const { id, one, two } = sheet();
    one([{ op: "cells.set", sheet: "s1", at: "B2", values: [[42]] }]);
    assert.deepEqual(two(ops).over?.map((o) => [o.cell, o.was]), over, what);
    const c = app.sheets.live(id).model.sheets.s1.cells, at = [2, 3, 4, 5, 6].find((r) => c[`A${r}`]?.v === "Rent");
    assert.equal(c[`B${at}`].v, over ? 110 : 42, what);
  }
});

test("two quick writes by somebody else, the first with a row put in, the second on another tab: that tab shows the new number and total", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["one"]] }, { op: "sheet.add", id: "s2", name: "Costs" }, { op: "cells.set", sheet: "s2", at: "A1", values: [["Rent", 100], ["Total", "=SUM(B1:B1)"]] }]);
  try {
    const a = await p.agent([{ op: "rows.insert", sheet: "s1", at: 1 }, { op: "cells.set", sheet: "s1", at: "A1", values: [["Costs 2026"]] }]);
    const b = await p.agent([{ op: "cells.set", sheet: "s2", at: "B1", values: [[250]] }]);
    const { G } = hooks.X;
    a.hear({ sheets: ["s1"] });
    await until(() => G.model.sheets.s1.cells.A1.v === "Costs 2026");
    b.hear({ sheets: ["s2"] });
    await until(() => G.model.sheets.s2.cells.B1.v === 250, 5000);
    assert.equal(G.engine.value("s2", 1, 1), 250);
  } finally { await p.stop(); }
});

test("a sort an earlier visit couldn't save, refused as somebody sorted those rows another way since: said, and as a sort", async () => {
  const sort = (order) => ({ op: "sort", sheet: "s1", at: 1, c1: 0, c2: 1, order });
  const p = await openSheet([{ op: "cells.set", at: "A1", values: ROWS }], { before: async (a, post) => {
    const url = `/api/artifacts/${a.id}/sheet/ops`, { seq, run } = await post(url, { ops: [{ op: "cells.set", sheet: "s1", at: "D1", values: [["x"]] }] });
    localStorage.setItem(`oa-unsaved:${a.id}:tab-gone`, JSON.stringify({ at: 1, batches: [{ id: "bearlier1", ops: [sort([4, 1, 2, 3, 0])], on: { seq, run, by: ["tab-gone"] } }] }));
    await post(url, { ops: [sort([1, 0, 2, 3, 4])] });
  } });
  try {
    const said = () => [...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" | ");
    await until(() => /last visit/.test(said()));
    assert.match(said(), /couldn't be saved \(a sort\): .*sorted another way/);
  } finally { await p.stop(); }
});
