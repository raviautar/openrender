// A page's edit made on the sheet before someone else's write, that takes that write away: said in the answer (over),
// so the page tells its person. A row, column or tab it deleted with their cells in it; a tab both gave a name.
// Found by test/sheet-merge-orders.test.mjs. Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";

let srv, app;
before(async () => { srv = await startServer({ watch: false, browser: null }); app = srv.app; });
after(async () => { await srv?.stop(); });

const AGENT = { name: "Agent", kind: "agent" };
function sheet() {
  const id = app.store.create({ type: "sheet", title: "Over" }).id;
  app.sheets.ops(id, [{ op: "cells.set", at: "A1", values: [["Item", "Qty"], ["Tea", 3], ["Jam", 2]] }, { op: "sheet.add", id: "s2", name: "Notes" }]);
  const { seq, run } = app.sheets.read(id);
  return { id, on: { seq, run, by: ["page"] } };
}
const page = (id, on, ops) => app.sheets.ops(id, ops, { client: "page", batch: `b${Math.random()}`, on });

test("a row, a column or a tab deleted with what someone wrote there meanwhile is said, with nothing to put back where it was", () => {
  for (const [what, op, took] of [["row", { op: "rows.delete", at: 3 }, "row"], ["column", { op: "cols.delete", at: "C" }, "column"], ["tab", { op: "sheet.delete", sheet: "s2" }, "tab"]]) {
    const { id, on } = sheet();
    app.sheets.ops(id, [{ op: "cells.set", sheet: what === "tab" ? "s2" : "s1", at: "C3", values: [["Jam for Sunday"]] }], { author: AGENT, client: "agent-1" });
    const r = page(id, on, [op]);
    assert.deepEqual(r.over?.map((o) => [o.cell, o.was, o.by, o.took, "put" in o]), [["C3", "Jam for Sunday", "Agent", took, false]], what);
  }
});

test("a tab both gave a name: the page that named it last is told the other name", () => {
  const { id, on } = sheet();
  app.sheets.ops(id, [{ op: "sheet.rename", sheet: "s2", name: "Notes for May" }], { author: AGENT, client: "agent-1" });
  const r = page(id, on, [{ op: "sheet.rename", sheet: "s2", name: "Notes, mine" }]);
  assert.deepEqual(r.over, [{ tab: true, sheet: "Notes, mine", sid: "s2", by: "Agent", agent: true, was: "Notes for May" }]);
  // and one deleted after someone gave it another name
  const two = sheet();
  app.sheets.ops(two.id, [{ op: "sheet.rename", sheet: "s2", name: "Notes for June" }], { author: AGENT, client: "agent-1" });
  assert.deepEqual(page(two.id, two.on, [{ op: "sheet.delete", sheet: "s2" }]).over, [{ tab: true, sheet: "Notes for June", sid: "s2", by: "Agent", agent: true, was: "Notes for June", took: "tab" }]);
  // one it had heard of is no news
  const now = app.sheets.read(id);
  assert.equal(page(id, { seq: now.seq, run: now.run, by: ["page"] }, [{ op: "sheet.rename", sheet: "s2", name: "Notes again" }]).over, undefined);
});

test("a tab deleted, rows it read sorted meanwhile, and the tab put back by Undo: it reads the row it read before", () => {
  const id = app.store.create({ type: "sheet", title: "Back" }).id;
  app.sheets.ops(id, [{ op: "cells.set", at: "A1", values: [["Name", "Amount"], ["Rent", 100], ["Food", 30], ["Gym", 20]] }, { op: "sheet.add", id: "s2", name: "Notes" }, { op: "cells.set", sheet: "s2", at: "A1", values: [["Rent is", "=Sheet1!B2"]] }]);
  const r0 = app.sheets.read(id), on = { seq: r0.seq, run: r0.run, by: ["page"] };
  app.sheets.ops(id, [{ op: "sheet.delete", sheet: "s2" }], { client: "page", batch: "b1", on });
  // the other tab sorts the rows by amount: nothing reads them now
  const r1 = app.sheets.read(id);
  app.sheets.ops(id, [{ op: "sort", sheet: "s1", at: 1, c1: 0, c2: 1, order: [2, 1, 0] }], { client: "page2", batch: "c1", on: { seq: r1.seq, run: r1.run, by: ["page2"] } });
  // the page that deleted it puts it back, as it had it, not having heard of the sort
  app.sheets.ops(id, [{ op: "undo.deleted", sheet: "s2", entry: { id: "s2", name: "Notes" }, after: "s1", data: { cells: { A1: { v: "Rent is" }, B1: { f: "=Sheet1!B2" } } } }], { client: "page", batch: "b2", on: { seq: r1.seq, run: r1.run, by: ["page"] } });
  const m = app.sheets.live(id).model;
  assert.equal(m.sheets.s1.cells.A4.v, "Rent");
  assert.equal(m.sheets.s2.cells.B1.f, "=Sheet1!B4");
});

test("a sort a page planned on the sheet before a tab that reads those rows came back is tried again here, and refused", () => {
  const id = app.store.create({ type: "sheet", title: "Late sort" }).id;
  app.sheets.ops(id, [{ op: "cells.set", at: "A1", values: [["Name", "Amount"], ["Rent", 100], ["Food", 30], ["Gym", 20]] }, { op: "sheet.add", id: "s2", name: "Notes" }, { op: "cells.set", sheet: "s2", at: "A1", values: [["Rent is", "=Sheet1!B2"]] }]);
  app.sheets.ops(id, [{ op: "sheet.delete", sheet: "s2" }], { client: "page", batch: "b1", on: (({ seq, run }) => ({ seq, run, by: ["page"] }))(app.sheets.read(id)) });
  const r1 = app.sheets.read(id), late = { seq: r1.seq, run: r1.run, by: ["page2"] };
  // the tab comes back before the other tab's sort, planned without it, gets there
  app.sheets.ops(id, [{ op: "undo.deleted", sheet: "s2", entry: { id: "s2", name: "Notes" }, after: "s1", data: { cells: { A1: { v: "Rent is" }, B1: { f: "=Sheet1!B2" } } } }], { client: "page", batch: "b2", on: { seq: r1.seq, run: r1.run, by: ["page"] } });
  assert.throws(() => app.sheets.ops(id, [{ op: "sort", sheet: "s1", at: 1, c1: 0, c2: 1, order: [2, 1, 0] }], { client: "page2", batch: "c1", on: late }), /Not sorted: it would change .*Notes/);
  assert.equal(app.sheets.live(id).model.sheets.s1.cells.A2.v, "Rent");
  // one planned on the sheet as it is goes as it is
  const r2 = app.sheets.read(id);
  assert.doesNotThrow(() => app.sheets.ops(id, [{ op: "sort", sheet: "s1", at: 2, c1: 0, c2: 1, order: [1, 0] }], { client: "page2", batch: "c2", on: { seq: r2.seq, run: r2.run, by: ["page2"] } }));
});

test("a row moved away and moved back by Undo, while another tab put a row in right under it: it comes back where it was, in the name and the chart", () => {
  const id = app.store.create({ type: "sheet", title: "Moved back" }).id;
  app.sheets.ops(id, [{ op: "cells.set", at: "A1", values: [["Name", "Amount"], ["Rent", 100], ["Food", 30], ["Fuel", 50], ["Gym", 20], ["Total", "=SUM(B2:B5)"]] }, { op: "chart.add", type: "bar", range: "A1:B5", at: "F2", id: "ch1" }, { op: "name.set", name: "Amounts", ref: "Sheet1!B2:B5" }]);
  const r0 = app.sheets.read(id), on = { seq: r0.seq, run: r0.run, by: ["page"] };
  // the other tab puts a row in over the total
  app.sheets.ops(id, [{ op: "rows.insert", sheet: "s1", at: 6, widen: true }, { op: "cells.set", sheet: "s1", at: "A6", values: [["Bike", 5]] }], { client: "page2", batch: "c1", on: { seq: r0.seq, run: r0.run, by: ["page2"] } });
  // the page, not having heard of it, moves Gym to the top and takes that back
  app.sheets.ops(id, [{ op: "rows.move", sheet: "s1", at: 5, to: 2 }], { client: "page", batch: "b1", on });
  app.sheets.ops(id, [{ op: "undo.move", sheet: "s1", axis: "rows", at: 1, count: 1, to: 5 }], { client: "page", batch: "b2", on });
  const m = app.sheets.live(id).model;
  assert.deepEqual([2, 3, 4, 5, 6, 7].map((r) => m.sheets.s1.cells[`A${r}`].v), ["Rent", "Food", "Fuel", "Gym", "Bike", "Total"]);
  // (the name and the chart took in Bike, put in over the total, with the sum)
  assert.equal(m.book.names.Amounts, "Sheet1!$B$2:$B$6");
  assert.equal(m.sheets.s1.charts[0].range, "A1:B6");
});
