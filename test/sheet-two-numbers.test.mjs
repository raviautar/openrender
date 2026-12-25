// =SUM(B1*1,21) kept in a Dutch sheet from before the comma was read as meant: it counts 21 as a number of its own and
// says nothing. The cell has a mark, its card says so, and one press makes it one number. Nothing changes by itself.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, $, until, sleep } from "./sheet-page.mjs";
import { commaMeant, ownForm } from "../viewer/sheet-formula.js";
import { hooks } from "../viewer/sheet.js";

after(() => setTimeout(() => process.exit(), 50));       // the page's own clocks

test("what is likely one number, and what isn't", () => {
  const m = commaMeant("=SUM(B1*1,21)", ",");
  assert.deepEqual([m.f, m.two, m.keep], ["=SUM(B1*1.21)", "1,21", "=SUM(B1*1, 21)"]);
  for (const f of ["=SUM(B1*1, 21)", "=SUM(B1:B4,21)", "=ROUND(B1,2)", "=SUM(1,21)", "=SUM(B1*1.21)", "=IF(B1>1,2,3)", "=B1", "=SUM(B1*1.5,21)", "=\"1,21\""]) assert.equal(commaMeant(f, ","), null, f);
  assert.equal(commaMeant("=SUM(B1*1,21)", "."), null);
  // typed today with a ; it says that it is two, and with a comma it is one
  assert.equal(commaMeant(ownForm("=SUM(B1*2;10)", ",", { typed: true }), ","), null);
  assert.equal(commaMeant(ownForm("=SUM(B1*1,21)", ",", { typed: true }), ","), null);
});

test("on the page: the card says it, one press mends the cell or all of them, or keeps it as two", async () => {
  const p = await openSheet([{ op: "book.update", locale: "nl-NL" }, { op: "cells.set", at: "A1", values: [[50, { f: "=SUM(A1*1,21)", fmt: "#,##0.00" }], [100, { f: "=SUM(A2*1,21)", fmt: "#,##0.00" }], [10, { f: "=SUM(A3*1,09)", fmt: "#,##0.00" }]] }]);
  const X = hooks.X, G = X.G, says = (r) => G.engine.show(G.sid, r, 1).text;
  assert.deepEqual([0, 1, 2].map(says), ["71,00", "121,00", "19,00"]);
  X.setSel(0, 1);
  X.notes.why(0, 1);
  assert.match($(".sx-ncard").textContent, /“1,21” counts as two numbers here, 1 and 21\. As one number, B1 would be 60,50, not 71,00\./);
  $('.sx-ncard [data-a="one"]').click();
  await until(() => says(0) === "60,50");
  assert.equal((await (async () => { await sleep(300); return p.cells(); })()).B1, "=SUM(A1*1.21)");
  X.undo();
  assert.equal(says(0), "71,00");
  X.notes.why(1, 1);
  $('.sx-ncard [data-a="two"]').click();
  assert.deepEqual([says(1), X.notes.two(1, 1), G.sheet().cells.B2.f], ["121,00", null, "=SUM(A2*1, 21)"]);
  X.notes.why(0, 1);
  assert.match($(".sx-ncard").textContent, /In all 2 on this tab/);
  $('.sx-ncard [data-a="oneall"]').click();
  assert.deepEqual([0, 1, 2].map(says), ["60,50", "121,00", "10,90"]);
  await sleep(300);
  await p.stop();
});
