// F4 in a sheet's formula (viewer/sheet-f4.js cycleRef): the reference at the caret cycles A1, $A$1, A$1, $A1, and a
// sheet's name that looks like a cell (Q1 in =Q1!A1) is never turned into $Q$1.

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";

globalThis.document ??= makeWindow().document;
const { cycleRef } = await import("../viewer/sheet-f4.js");

test("the reference at the caret cycles through its four forms", () => {
  let v = "=A1+B2", p = 2;
  const seen = [];
  for (let k = 0; k < 4; k++) { const g = cycleRef(v, p); v = g.value; p = g.at; seen.push(v); }
  assert.deepEqual(seen, ["=$A$1+B2", "=A$1+B2", "=$A1+B2", "=A1+B2"]);
});

test("a sheet named like a cell stays a name; F4 there does nothing", () => {
  assert.equal(cycleRef("=Q1!A1", 2), null);
  assert.equal(cycleRef("='Q1'!A1", 3), null);
  assert.equal(cycleRef("=Q1!A1", 6).value, "=Q1!$A$1", "the cell after it still cycles");
});
