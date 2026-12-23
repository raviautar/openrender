// In the page: rows written under the data say what grew, and one Undo takes back only that; a total row pasted or typed
// under the rows stays out of the table the page makes of them, so a sort or a filter can't take it in among them.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, type, until, sleep, $ } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

let p;
after(async () => { await p?.stop(); setTimeout(() => process.exit(), 50); });
const FRUIT = [["Item", "Qty"], ["Apples", 10], ["Pears", 20], ["Plums", 30], ["Figs", 40]];
const toasts = () => [...document.querySelectorAll(".toast")].map((t) => t.textContent);

test("a block pasted under the data with its own Total row: the sum takes in its rows, the table stops above its Total, one Undo keeps the rows", async () => {
  p = await openSheet([{ op: "cells.set", at: "A1", values: FRUIT }, { op: "cells.set", at: "E1", values: [["=SUM(B2:B5)"]] }]);
  const { X, G } = { X: hooks.X, G: hooks.X.G };
  Object.defineProperty(globalThis.navigator, "clipboard", { configurable: true, value: { read: async () => { throw new Error("no"); }, readText: async () => "Kiwis\t50\nLimes\t60\nTotal\t=SUM(B2:B7)" } });
  X.setSel(5, 0);
  await X.pasteSel();
  await until(() => G.model.sheets.s1.cells.A8);
  const S = G.model.sheets.s1;
  assert.equal(S.cells.E1.f, "=SUM(B2:B7)");
  assert.equal(G.engine.value("s1", 0, 4), 210);
  assert.deepEqual(S.tables.map((t) => t.range), ["A1:B7"]);
  assert.ok(toasts().some((t) => /Rows 6 to 7 count in E1/.test(t)), toasts().join(" | "));
  X.undo();
  assert.equal(S.cells.E1.f ?? G.model.sheets.s1.cells.E1.f, "=SUM(B2:B5)");
  assert.equal(G.model.sheets.s1.cells.A7.v, "Limes");
  await X.settled?.();
});

test("rows typed under a table, then a Total typed under them: the table takes in the rows, not the Total", async () => {
  const { X, G } = { X: hooks.X, G: hooks.X.G };
  X.apply([{ op: "cells.clear", range: "A6:B8" }, { op: "table.add", range: "A1:B5" }]);
  type("A6", "Kiwis"); type("B6", "50");
  type("A7", "Total"); type("B7", "=SUM(B2:B6)");
  await sleep(50);
  assert.deepEqual(G.model.sheets.s1.tables.map((t) => t.range), ["A1:B6"]);
  assert.equal(G.engine.value("s1", 6, 1), 150);
});
