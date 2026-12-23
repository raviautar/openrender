// Version history in the page: each version says what it changed, and a person's change is taken back from there,
// keeping what came after it; one Undo puts it again.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, sleep, until, $ } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

let p;
const real = Date.now;
let ahead = 0;
// a minute and more later: the next write starts a version of its own
const later = () => { ahead += 2 * 60 * 1000; Date.now = () => real() + ahead; };
after(async () => { Date.now = real; await p?.stop(); setTimeout(() => process.exit(), 50); });
const settle = async () => { await sleep(30); await hooks.X.settled?.(); };
const toasts = () => [...document.querySelectorAll(".toast")].map((t) => t.textContent);

test("a person's mistake taken back from the history: its cells as before, what came after stays and is said", async () => {
  p = await openSheet([{ op: "cells.set", at: "A1", values: [["Item", "Qty"], ["Pens", 59], ["Pads", 36], ["Ink", 4], ["Tape", 41]] }]);
  const { X } = hooks, G = X.G, B = () => [2, 3, 4, 5].map((r) => G.model.sheets.s1.cells["B" + r]?.v);
  later();
  X.apply([{ op: "cells.set", sheet: "s1", at: "B2", values: [[20], [15], [7]] }]);            // the mistake
  await settle();
  later();
  X.apply([{ op: "cells.set", sheet: "s1", at: "B5", values: [[70]] }, { op: "cells.set", sheet: "s1", at: "B4", values: [[8]] }]);   // later work, one cell of the mistake again
  await settle();
  await X.side.openHistory();
  await until(() => document.querySelectorAll(".ver-take").length >= 2, 5000);
  const what = [...document.querySelectorAll(".ver-what")].map((e) => e.textContent);
  assert.deepEqual(what.slice(0, 2), ["Changed B4:B5 on “Sheet1”", "Changed B2:B4 on “Sheet1”"]);
  document.querySelectorAll(".ver-take")[1].dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {} });
  await until(() => G.model.sheets.s1.cells.B2.v === 59, 5000);
  assert.deepEqual(B(), [59, 36, 8, 70]);
  assert.ok(toasts().some((t) => /Took back your change of .*: B2:B3 on “Sheet1”\. B4 on “Sheet1” was changed again since and stays as now\./.test(t)), toasts().join(" | "));
  await settle();
  const c = await p.cells();
  assert.deepEqual([c.B2, c.B3, c.B4, c.B5], [59, 36, 8, 70]);
  X.undo();
  await settle();
  assert.deepEqual(B(), [20, 15, 8, 70]);
});
