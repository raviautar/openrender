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
  // one it had heard of is no news
  const now = app.sheets.read(id);
  assert.equal(page(id, { seq: now.seq, run: now.run, by: ["page"] }, [{ op: "sheet.rename", sheet: "s2", name: "Notes again" }]).over, undefined);
});
