// Take back this change, after the sheet's rows and columns moved: the old values go back to the rows and columns they
// belong to now, a row deleted since is left alone and named, and the toast says the cells moved.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, sleep, until } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

let p;
const real = Date.now;
let ahead = 0;
const later = () => { ahead += 2 * 60 * 1000; Date.now = () => real() + ahead; };
after(async () => { Date.now = real; await p?.stop(); setTimeout(() => process.exit(), 50); });
const settle = async () => { await sleep(30); await hooks.X.settled?.(); };
const toasts = () => [...document.querySelectorAll(".toast")].map((t) => t.textContent);
const STOCK = [["Item", "Qty"], ["Pens", 59], ["Pads", 36], ["Ink", 4], ["Tape", 41]];

// the person's change, then the agent's moves, then Take back on the person's version (the one under the agent's)
async function scene(moves, names) {
  const { X } = hooks;
  later();
  const a0 = await p.agent([{ op: "cells.clear", sheet: "s1", range: "A1:Z40" }, { op: "cols.delete", sheet: "s1", at: "A", count: 5 }, { op: "cells.set", sheet: "s1", at: "A1", values: STOCK }]);
  a0.hear(); await settle(); await sleep(200);
  later();
  X.apply([{ op: "cells.set", sheet: "s1", at: "B2", values: [[null], [null], [null]] }]);      // the mistake: Qty of Pens, Pads, Ink cleared
  await settle();
  later();
  const a = await p.agent(moves);
  a.hear(); await settle(); await sleep(300);
  await X.side.openHistory();
  await until(() => document.querySelectorAll(".ver-take").length >= 2, 5000);
  document.querySelectorAll(".ver-take")[1].dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {} });
  await sleep(500); await settle();
  const c = await p.cells();
  return { c, row: (n) => names.map((x, k) => [x, c[`${n}${k + 2}`] ?? null]), said: (toasts().at(-1) || "").replace(/Undo$/, "") };
}

test("taken back after rows came in above, rows were deleted, the rows were sorted, and a column was put in between", async () => {
  p = await openSheet([{ op: "cells.set", at: "A1", values: STOCK }]);
  document.querySelectorAll(".toast").forEach((t) => t.remove());

  // Home's case: three rows in at row 2 with names only; Pens, Pads, Ink are rows 5 to 7 now
  let r = await scene([{ op: "rows.insert", sheet: "s1", at: 2, count: 3 }, { op: "cells.set", sheet: "s1", at: "A2", values: [["New 1"], ["New 2"], ["New 3"]] }]);
  assert.deepEqual(["A", "B"].map((col) => [2, 3, 4, 5, 6, 7].map((n) => r.c[`${col}${n}`] ?? null)), [["New 1", "New 2", "New 3", "Pens", "Pads", "Ink"], [null, null, null, 59, 36, 4]]);
  assert.match(r.said, /^Took back your change of .*: B5:B7 on “Sheet1” \(B2:B4 on “Sheet1” then: rows or columns moved since\)\.$/);

  // Pads' row deleted since: Pens and Ink get theirs, Pads' is named
  r = await scene([{ op: "rows.delete", sheet: "s1", at: 3, count: 1 }]);
  assert.deepEqual([2, 3, 4].map((n) => [r.c[`A${n}`], r.c[`B${n}`] ?? null]), [["Pens", 59], ["Ink", 4], ["Tape", 41]]);
  assert.match(r.said, /: B2:B3 on “Sheet1” \(B4 on “Sheet1” then: rows or columns moved since\)\. B3 on “Sheet1” is left as now: its row or column was deleted since\.$/);

  // sorted by Qty, highest first: the cleared ones at the bottom
  r = await scene([{ op: "sort", sheet: "s1", range: "A1:B5", header: true, by: [{ col: "B", desc: true }] }]);
  assert.equal(r.c.A2, "Tape");
  assert.deepEqual(Object.fromEntries([2, 3, 4, 5].map((n) => [r.c[`A${n}`], r.c[`B${n}`]])), { Tape: 41, Pens: 59, Pads: 36, Ink: 4 });

  // a column put in between: Qty is C now
  r = await scene([{ op: "cols.insert", sheet: "s1", at: "B", count: 1 }, { op: "cells.set", sheet: "s1", at: "B1", values: [["Colour"]] }]);
  assert.deepEqual([2, 3, 4, 5].map((n) => [r.c[`A${n}`], r.c[`B${n}`] ?? null, r.c[`C${n}`]]), [["Pens", null, 59], ["Pads", null, 36], ["Ink", null, 4], ["Tape", null, 41]]);
  assert.match(r.said, /: C2:C4 on “Sheet1” \(B2:B4 on “Sheet1” then: rows or columns moved since\)\.$/);

  // a version from before they said where they end: no telling how rows moved, so rows that hold something else now are
  // left alone and named, never filled
  const { X } = hooks, req = X.req;
  X.req = async (...x) => { const out = await req(...x); if (/\/versions$/.test(x[1]) && Array.isArray(out)) for (const v of out) delete v.end; return out; };
  try { r = await scene([{ op: "rows.insert", sheet: "s1", at: 2, count: 1 }, { op: "cells.set", sheet: "s1", at: "A2", values: [["New 1"]] }]); } finally { X.req = req; }
  assert.deepEqual([2, 3, 4, 5].map((n) => [r.c[`A${n}`], r.c[`B${n}`] ?? null]), [["New 1", null], ["Pens", null], ["Pads", null], ["Ink", null]]);
  assert.equal(r.said, "Nothing taken back: B2:B4 on “Sheet1” are left as now: their rows hold something else now, so they can't be found again.");
});
