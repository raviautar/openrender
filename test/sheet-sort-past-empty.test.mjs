// A list that goes on past an empty row, as an export has one every so often: Sort asks once and sorts all of it, the
// empty rows at its end; Remove duplicates looks at all of it. Groups with their own totals or headings stay groups.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { planSort } from "../viewer/sheet-sort.js";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { tableFrom } from "../viewer/sheet-table.js";
import { HW, HH } from "../viewer/sheet-grid.js";
import { openSheet, until, sleep, click } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

after(() => setTimeout(() => process.exit(), 50));
const LIST = [["Day", "Item", "Amount"], ["Mon", "tea", 5], ["Sat", "cake", ""], ["Tue", "cake", 9], [], ["Wed", "tea", 7], ["Mon", "tea", 5], [], ["Fri", "rolls", 12], ["Sun", "tea", 3]];

function plan(values, col = "C") {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values }]);
  const engine = createEngine(m), value = (r, c) => engine.value("s1", r, c), all = tableFrom(engine, "s1", m.sheets.s1, 1, 0);
  const p = planSort(m, "s1", all, [{ col, desc: true }], false, { value, engine, follow: true, over: true });
  const undo = p.ops.length ? applySheetOps(m, p.ops.map((o) => ({ ...o, sheet: "s1" })), { engine }).undo : null;
  engine.rebuild();
  return { p, all, undo, m, engine, col: (c) => values.map((_, r) => value(r, c) ?? "") };
}

test("one list: every row by the column, a row without a value after them, the empty rows last", () => {
  const x = plan(LIST);
  assert.deepEqual([x.all.r2, x.p.gaps], [9, 2]);
  assert.deepEqual(x.col(2), ["Amount", 12, 9, 7, 5, 5, 3, "", "", ""]);
  assert.deepEqual(x.col(0), ["Day", "Fri", "Tue", "Wed", "Mon", "Mon", "Sun", "Sat", "", ""]);
  applySheetOps(x.m, x.undo); x.engine.rebuild();
  assert.deepEqual(x.col(0), LIST.map((r) => r[0] ?? ""), "one undo puts them back");
});

test("groups with totals under them aren't one list", () => {
  const x = plan([["Item", "Qty", "Amount"], ["a", 1, 5], ["b", 2, 9], ["c", 2, 4], ["Total", "", "=SUM(C2:C4)"], [], ["d", 1, 7], ["e", 3, 1], ["f", 3, 2], ["Total", "", "=SUM(C7:C9)"]]);
  assert.equal(x.p.gaps, undefined);
  assert.deepEqual([x.engine.value("s1", 4, 2), x.engine.value("s1", 9, 2)], [18, 10]);
});

test("a total of all of it under the list, typed or a sum, parts nothing: it stays there, and all rows are sorted", () => {
  const H = ["Item", "Qty", "Amount"], one = [["a", 1, 5], ["b", 2, 9], ["c", 3, 4]], two = [["d", 1, 12], ["e", 2, 1], ["f", 2, 8]], order = (x) => x.col(0).filter(Boolean).join(" ");
  for (const [what, foot] of [["typed", [["Total", "", 39]]], ["typed in every column", [["Total", 11, 39]]], ["sums", [["Total", "=SUM(B2:B8)", "=SUM(C2:C8)"]]], ["after an empty row", [[], ["Total", "", 39]]]]) {
    const x = plan([H, ...one, [], ...two, ...foot]);
    assert.deepEqual([x.p.gaps, x.p.unsure, order(x)], [1, false, "Item d b f a c e Total"], what);
  }
  // a total of only the last rows is their group's
  for (const own of [21, "=SUM(C6:C8)"]) assert.equal(order(plan([H, ...one, [], ...two, ["Total", "", own]])), "Item b a c d f e Total");
  // without an empty row: a typed total with every column filled is one by its sums; a client called Total is a row
  assert.equal(order(plan([H, ...one, ...two, ["Total", 11, 39]])), "Item d b f a c e Total");
  assert.equal(order(plan([H, ["a", 1, 5], ["Total", 2, 9], ["c", 3, 4]])), "Item Total a c");
});

const X = () => hooks.X;
const names = () => Array.from({ length: 10 }, (_, r) => X().G.engine.show(X().G.sid, r, 0).text);
const item = (w) => [...document.querySelectorAll(".menu button")].find((b) => (b.querySelector(".label") || b).textContent.trim() === w);
const press = (el) => el.dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {} });
async function menu(...path) {
  X().setSel(1, 2);
  click(X().grid.scroller, "contextmenu", { clientX: HW + 2 * 92 + 40, clientY: HH + 23 + 10 });
  for (const w of path) { await sleep(10); press(item(w)); }
  await until(() => document.querySelector("dialog"));
  return document.querySelector("dialog");
}
const answer = (d, value) => { const b = [...d.querySelectorAll("button")].find((x) => x.value === value || x.getAttribute("value") === value); click(b, "click"); };

test("from the cell's menu: Sort asks which rows, and Sort all takes all of them", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: LIST }]);
  try {
    let d = await menu("Sort", "Sort by column C: Largest first");
    assert.match(d.textContent, /Sort all 7 rows\?/);
    assert.match(d.textContent, /goes on past 2 empty rows/);
    assert.match(d.textContent, /Only rows 1 to 4/);
    answer(d, "yes"); await sleep(30);
    assert.deepEqual(names(), ["Day", "Fri", "Tue", "Wed", "Mon", "Mon", "Sun", "Sat", "", ""]);
    X().undo();
    assert.deepEqual(names(), LIST.map((r) => r[0] ?? ""));
    document.querySelectorAll("dialog").forEach((x) => x.remove());
    d = await menu("Sort", "Sort by column C: Largest first");
    answer(d, "other"); await sleep(30);
    assert.deepEqual(names(), ["Day", "Tue", "Mon", "Sat", "", "Wed", "Mon", "", "Fri", "Sun"], "only the first three");
    X().undo();
    document.querySelectorAll("dialog").forEach((x) => x.remove());
    d = await menu("Remove duplicates");
    assert.match(d.textContent, /Remove 1 repeated row\?/);
    assert.match(d.textContent, /Row 7 has the same/);
  } finally { await p.stop(); }
});

test("from the menu: the total under the list is named; a group sorted on its own says which rows that were", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Item", "Qty", "Amount"], ["a", 1, 5], ["b", 2, 9], ["c", 3, 4], [], ["d", 1, 12], ["e", 2, 1], ["Total", "", 31]] }]);
  try {
    const d = await menu("Sort", "Sort by column C: Largest first");
    assert.match(d.textContent, /Sort all 5 rows\?/); assert.match(d.textContent, /to its end\. “Total” stays under it\./);
    answer(d, "yes"); await sleep(30);
    assert.deepEqual(names().slice(0, 8), ["Item", "d", "b", "a", "c", "e", "", "Total"]);
    X().undo(); document.querySelectorAll("dialog").forEach((x) => x.remove());
    await p.post(`${p.at}/ops`, { ops: [{ op: "cells.set", at: "C8", values: [[13]] }] });
    await until(() => X().G.engine.value(X().G.sid, 7, 2) === 13);
    X().setSel(1, 2); click(X().grid.scroller, "contextmenu", { clientX: HW + 2 * 92 + 40, clientY: HH + 23 + 10 });
    for (const w of ["Sort", "Sort by column C: Largest first"]) { await sleep(10); press(item(w)); }
    await until(() => /Sorted rows 2 to 4\. What is past the empty row stays as it was/.test([...document.querySelectorAll(".toast")].map((t) => t.textContent).join()));
    assert.deepEqual(names().slice(0, 8), ["Item", "b", "a", "c", "", "d", "e", "Total"]);
  } finally { await p.stop(); }
});

test("a budget by year sorted from its column's menu: the years stay on top, and no empty row is spoken of", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Post", 2025, 2026], ["Rent", 900, 940], ["Gas", 60, 72], ["Bus", 45, 30]] }]);
  try {
    click(X().grid.scroller, "contextmenu", { clientX: HW + 92 + 40, clientY: HH - 6 });
    await sleep(10); press(item("Sort sheet: Smallest first"));
    await until(() => names()[1] === "Bus"); assert.deepEqual(names().slice(0, 4), ["Post", "Bus", "Gas", "Rent"]);
    await sleep(30); assert.doesNotMatch([...document.querySelectorAll(".toast")].map((t) => t.textContent).join(), /empty row/);
  } finally { await p.stop(); }
});
