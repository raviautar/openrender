// What a total leaves out without a word: text in the cells it adds up, and in a sum by category an amount of the other
// sign from the most it picks (a refund, income without a rule). Said at the total and every total over it, with one
// click to it.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import { HW, HH } from "../viewer/sheet-grid.js";
import { openSheet, $, sleep, until, fire } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

const cells = (o) => Object.fromEntries(Object.entries(o).map(([a, v]) => [a, typeof v === "string" && v.startsWith("=") ? { f: v } : { v }]));
const book = (tabs) => ({ book: { sheets: Object.keys(tabs).map((name, i) => ({ id: "s" + i, name })), names: {} }, sheets: Object.fromEntries(Object.values(tabs).map((c, i) => ["s" + i, { cells: cells(c) }])) });
const at = (o) => o && [...o.text.map((x) => `${x.sid}!${x.r},${x.c} “${x.t}”`), ...o.signs.map((x) => `${x.sid}!${x.r},${x.c} ${x.v}`)];

const MARCH = { A1: "What", B1: "Amount", C1: "Category", A2: "Shop", B2: -40, C2: "Groceries", A3: "Refund", B3: 12, C3: "Groceries", A4: "Shop", B4: -30, C4: "Groceries",
  A5: "Garage", B5: "85 cash", C5: "Transport", A6: "Gift", B6: 250, C6: "Other", A7: "Fee", B7: -10, C7: "Other", A8: "Fee", B8: -5, C8: "Other", B10: "=SUM(B2:B8)" };
const YEAR = { A1: "Groceries", B1: '=-SUMIF(INDIRECT("Mar!C:C"),A1,INDIRECT("Mar!B:B"))', A2: "Other", B2: "=-SUMIF(Mar!C:C,A2,Mar!B:B)", A3: "Transport", B3: "=-SUMIF(Mar!C:C,A3,Mar!B:B)",
  A4: "Rent", B4: "=-SUMIF(Mar!C:C,A4,Mar!B:B)", B5: "=SUM(B1:B4)", B6: '="Left: "&TEXT(B5,"0")' };

test("text in an amount cell a sum skips is said at the sum and at every total over it, not a heading or a column of names", () => {
  const e = createEngine(book({ Year: YEAR, Mar: MARCH }));
  assert.equal(e.show("s1", 9, 1).text, "177");
  assert.deepEqual(at(e.leftOut("s1", 9, 1)), ["s1!4,1 “85 cash”"]);        // Mar!B10, =SUM(B2:B8)
  assert.deepEqual(at(e.leftOut("s0", 2, 1)), ["s1!4,1 “85 cash”"]);        // Transport: SUMIF picks the garage row
  // =SUM(A1:B3): a column of names and a heading above the numbers are no amounts
  const f = createEngine(book({ T: { A1: "Name", B1: "Hours", A2: "Tom", B2: 1, A3: "Maya", B3: 2, C1: "=SUM(A1:B3)" } }));
  assert.equal(f.leftOut("s0", 0, 2), null);
});

test("a sum by category says an amount of the other sign from the most it picks, and a total over it says it too", () => {
  const e = createEngine(book({ Year: YEAR, Mar: MARCH }));
  assert.deepEqual(at(e.leftOut("s0", 0, 1)), ["s1!2,1 12"]);               // a refund among groceries
  assert.deepEqual(e.leftOut("s0", 0, 1).signs[0].rest, -1);
  assert.deepEqual(at(e.leftOut("s0", 1, 1)), ["s1!5,1 250"]);              // income without a rule, in Other
  assert.equal(e.leftOut("s0", 3, 1), null);                                // nothing picked
  assert.deepEqual(at(e.leftOut("s0", 4, 1)).sort(), ["s1!2,1 12", "s1!4,1 “85 cash”", "s1!5,1 250"]);
  assert.deepEqual(at(e.leftOut("s0", 5, 1)).sort(), ["s1!2,1 12", "s1!4,1 “85 cash”", "s1!5,1 250"]);
  // as many in as out: a balance, not a slip
  const g = createEngine(book({ T: { A1: "x", B1: 5, A2: "x", B2: -5, C1: '=SUMIF(A1:A2,"x",B1:B2)' } }));
  assert.equal(g.leftOut("s0", 0, 2), null);
});

test("once the text is a number, the sum says nothing; worked out again after each change", () => {
  const m = book({ Year: YEAR, Mar: MARCH });
  const e = createEngine(m);
  assert.ok(e.leftOut("s1", 9, 1));
  m.sheets.s1.cells.B5 = { v: -85 };
  e.touch("s1", ["B5"]);
  assert.equal(e.show("s1", 9, 1).text, "92");
  assert.equal(e.leftOut("s1", 9, 1), null);
});

test("over the tabs of a year (Jan:Mar!B2:B9) the text on one of them is said", () => {
  const e = createEngine(book({ Year: { A1: "=SUM(Jan:Mar!B2:B9)" }, Jan: { B2: -10, B3: -20 }, Feb: { B2: -5, B3: "twelve" }, Mar: { B2: -1 } }));
  assert.equal(e.show("s0", 0, 0).text, "-36");
  assert.deepEqual(at(e.leftOut("s0", 0, 0)), ["s2!2,1 “twelve”"]);
});

let p = null;
after(() => setTimeout(() => process.exit(), 50));
test("on the page: a ring at the total, its tip says what, and a click on it goes to the cell", async () => {
  p = await openSheet([{ op: "cells.set", at: "A1", values: [["Shop", -40], ["Garage", "85 cash"], ["Shop", -30], ["Total", "=SUM(B1:B3)"]] }]);
  const { G } = hooks.X;
  G.engine.leftOut(G.sid, 3, 1);
  assert.ok(G.engine.leftOutKnown(G.sid, 3, 1));
  const sc = $(".sg-scroll");
  sc.scrollLeft = sc.scrollTop = 0;
  const pt = (dx, dy) => ({ pointerType: "mouse", pointerId: 1, button: 0, clientX: HW + 92 + dx, clientY: HH + 3 * 23 + dy, target: sc, preventDefault() {}, stopPropagation() {} });
  assert.equal(hooks.X.grid.hit(pt(4, 4).clientX, pt(4, 4).clientY).area, "leftout");
  assert.equal(hooks.X.grid.hit(pt(60, 12).clientX, pt(60, 12).clientY).area, "cell");
  sc.dispatchEvent({ type: "pointermove", ...pt(60, 12) });
  assert.match(document.querySelector(".sx-errtip")?.textContent || "", /1 cell isn't a number and is left out of this: B2 “85 cash”/);
  // a finger's tap shows it too, until the next tap, wherever that is (a button above the grid: it stayed there)
  sc.dispatchEvent({ type: "pointerleave", ...pt(60, 12) });
  assert.equal(document.querySelector(".sx-errtip"), null);
  const at = pt(60, 12), finger = { ...at, pointerType: "touch", pointerId: 7, offsetX: at.clientX, offsetY: at.clientY };
  sc.dispatchEvent({ type: "pointerdown", ...finger, timeStamp: 100 });
  sc.dispatchEvent({ type: "pointerup", ...finger, timeStamp: 180 });
  await sleep(50);
  assert.ok(document.querySelector(".sx-errtip"), "shown by a tap");
  fire("pointerdown", { pointerType: "touch", pointerId: 8, target: document.body, clientX: 10, clientY: 10, stopPropagation() {} });
  assert.equal(document.querySelector(".sx-errtip"), null, "gone at the next tap");
  sc.dispatchEvent({ type: "pointermove", ...pt(60, 12) });
  sc.dispatchEvent({ type: "pointerdown", ...pt(4, 4) });
  fire("pointerup", pt(4, 4));
  await sleep(50);
  assert.deepEqual([G.sel.r, G.sel.c], [1, 1]);
  assert.ok([...document.querySelectorAll(".toast")].some((t) => /“85 cash” isn't a number, so the total at B4 leaves it out/.test(t.textContent)));
  await p.stop();
});

test("a link from a dashboard (#look=85 cash) opens the sheet on that cell, found by what it shows", async () => {
  p = await openSheet([{ op: "cells.set", at: "A1", values: [["Shop", -40], ["Garage", "85 cash"], ["Refund", 212.64]] }], { before: () => { location.hash = "#look=85%20cash"; } });
  try { assert.deepEqual([hooks.X.G.sel.r, hooks.X.G.sel.c], [1, 1]); } finally { await p.stop(); }
  p = await openSheet([{ op: "cells.set", at: "A1", values: [["Shop", -40], ["Garage", "85 cash"], ["Refund", 212.64]] }], { before: () => { location.hash = "#look=212.64"; } });
  try { assert.deepEqual([hooks.X.G.sel.r, hooks.X.G.sel.c], [2, 1]); } finally { location.hash = ""; await p.stop(); }
});
