// In an older version, Put these cells back: the selected cells as they are in it go into today's sheet, the rest stays
// as it is now, and one Undo takes it back. Rows whose name is another now are said first.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, sleep, $, button, click } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

let p;
after(async () => { await p?.stop(); setTimeout(() => process.exit(), 50); });
const settle = async () => { await sleep(30); await hooks.X.settled?.(); };
const toasts = () => [...document.querySelectorAll(".toast")].map((t) => t.textContent);

test("two cells put back from an older version: those two as they were, what came after stays, one Undo", async () => {
  p = await openSheet([{ op: "cells.set", at: "A1", values: [["ann", 59, "=B1*2"], ["bob", 36, "=B2*2"], ["cat", 4, "=B3*2"], ["dan", 41, "=B4*2"]] }, { op: "cells.format", range: "B1:B4", fmt: "0.00" }]);
  const { X } = hooks, G = X.G;
  document.activeElement = $(".sx-sink");
  const old = JSON.parse(JSON.stringify({ book: G.model.book, sheets: G.model.sheets }));
  X.apply([{ op: "cells.set", sheet: "s1", at: "B1", values: [[1], [2], [3], [4]] }, { op: "cells.set", sheet: "s1", at: "D1", values: [["checked"]] }]);
  await settle();
  await X.showVersion({ id: "v1", at: Date.now() - 60000, author: "You" }, old);
  X.setSel(1, 1); X.setSel(2, 2, { extend: true });          // B2:C3; C2 and C3 are the same in both
  await X.putBack();
  await settle();
  assert.equal(G.viewing, null);
  const S = G.model.sheets.s1, B = () => [1, 2, 3, 4].map((r) => G.model.sheets.s1.cells["B" + r].v);
  assert.deepEqual(B(), [1, 36, 4, 4]);
  assert.equal(S.cells.B2.fmt, "0.00");
  assert.equal(S.cells.D1.v, "checked");
  assert.equal(G.engine.value("s1", 1, 2), 72);
  assert.ok(toasts().some((t) => /Put back 2 cells as they were on/.test(t)), toasts().join(" | "));
  const c = await p.cells();
  assert.deepEqual([c.B1, c.B2, c.B3, c.B4, c.D1], [1, 36, 4, 4, "checked"]);
  X.undo();
  await settle();
  assert.deepEqual(B(), [1, 2, 3, 4]);
  assert.equal(G.model.sheets.s1.cells.D1.v, "checked");
});

test("a row put in above since: it says which row is another one now, and puts back only when asked", async () => {
  const { X } = hooks, G = X.G;
  const old = JSON.parse(JSON.stringify({ book: G.model.book, sheets: G.model.sheets }));      // B: 1, 2, 3, 4
  X.apply([{ op: "rows.insert", sheet: "s1", at: 1, count: 1 }]);
  await settle();
  await X.showVersion({ id: "v2", at: Date.now() - 30000, author: "You" }, old);
  X.setSel(1, 1);
  const asked = X.putBack();
  await sleep(20);
  const body = document.querySelector("dialog")?.textContent || "";
  assert.match(body, /Row 2 was “bob” in this version and is “ann” now/);
  click(button("Put them back"));
  await asked;
  await settle();
  assert.equal(G.model.sheets.s1.cells.B2.v, 2);
  assert.equal(G.model.sheets.s1.cells.A2.v, "ann");
});

test("put back with a filter hiding rows of the selection: the rows it hides keep today's cells, and the line says how many", async () => {
  await p?.stop();
  document.querySelectorAll(".toast").forEach((t) => t.remove());
  p = await openSheet([
    { op: "cells.set", at: "A1", values: [["Who", "Region", "Paid"], ["ann", "North", 10], ["bob", "South", 20], ["cat", "North", 30], ["dan", "South", 40], ["eve", "North", 50]] },
    { op: "table.add", id: "t1", range: "A1:C6" },
    // the filter everyone sees: only North, there in the older version too
    { op: "filter.set", sheet: "s1", table: "t1", col: "B", values: ["North"] },
  ]);
  const { X } = hooks, G = X.G;
  const old = JSON.parse(JSON.stringify({ book: G.model.book, sheets: G.model.sheets }));
  X.apply([{ op: "cells.set", sheet: "s1", at: "C2", values: [[11], [21], [31], [41], [51]] }]);
  await settle();
  await X.showVersion({ id: "v1", at: Date.now() - 60000, author: "You" }, old);
  X.setSel(1, 2); X.setSel(5, 2, { extend: true });      // C2 to C6 as shown: ann, cat, eve
  await X.putBack();
  await settle();
  const c = await p.cells();
  assert.deepEqual([c.C2, c.C3, c.C4, c.C5, c.C6], [10, 21, 30, 41, 50]);
  assert.ok(toasts().some((t) => /Put back 3 cells as they were on .*\. 2 rows a filter hides were left as they are\./.test(t)), toasts().join(" | "));
});
