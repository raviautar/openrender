// What the menus call the two ways to sort, what a refused sort says, and a finger on a heading's filter button.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { HW, HH } from "../viewer/sheet-grid.js";
import { openSheet, until, sleep, click, fire, $ } from "./sheet-page.mjs";
import { sortNames } from "../viewer/sheet-menus.js";
import { hooks } from "../viewer/sheet.js";

after(() => setTimeout(() => process.exit(), 50));
const X = () => hooks.X;
const labels = () => [...document.querySelectorAll(".menu button")].map((b) => (b.querySelector(".label") || b).textContent.trim());
const item = (w) => [...document.querySelectorAll(".menu button")].find((b) => (b.querySelector(".label") || b).textContent.trim() === w);
const press = (el) => el.dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {} });
const toasts = () => [...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" | ");

test("a column of words sorts A to Z, one of dates oldest first, one of numbers smallest first", () => {
  const names = (list) => sortNames((r) => (Array.isArray(list[r]) ? { value: list[r][0], fmt: list[r][1] } : { value: list[r] }), 0, list.length - 1)[0];
  assert.equal(names(["Region", "North", "South", 7]), "A to Z");
  assert.equal(names(["Amount", 5, "n/a", 7, 9]), "Smallest first");
  assert.equal(names(["Day", [46000, "yyyy-mm-dd"], [46001, "yyyy-mm-dd"], null]), "Oldest first");
  assert.equal(names(["Region"]), "A to Z");
  assert.equal(names([3]), "Smallest first");
});

test("the cell's menu says it for the column it is on", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Region", "Amount"], ["North", 5], ["South", 3], ["East", 9]] }]);
  try {
    for (const [c, want] of [[0, "Sort by column A: A to Z"], [1, "Sort by column B: Smallest first"]]) {
      X().setSel(1, c);
      click(X().grid.scroller, "contextmenu", { clientX: HW + c * 92 + 40, clientY: HH + 23 + 10 });
      await sleep(10); press(item("Sort")); await sleep(10);
      assert.ok(labels().includes(want), `${want}: ${labels().filter((l) => l.startsWith("Sort"))}`);
    }
  } finally { await p.stop(); }
});

test("a sort that would make an error says which", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [[3, ""], [1, "=A1"], [2, ""]] }]);
  try {
    X().setSel(0, 0, { range: { r1: 0, c1: 0, r2: 2, c2: 1 } });
    click(X().grid.scroller, "contextmenu", { clientX: HW + 40, clientY: HH + 10 });
    await sleep(10); press(item("Sort")); await sleep(10); press(item("Sort by column A: Smallest first"));
    await until(() => /Not sorted/.test(toasts()), 3000);
    assert.match(toasts(), /from 3 to #REF!/);
    assert.doesNotMatch(toasts(), /\{|object/);
  } finally { await p.stop(); }
});

test("a finger on the filter button of the heading that is selected opens the filter, not the heading for typing", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Region", "Amount"], ["North", 5], ["South", 3], ["East", 9]] }, { op: "table.add", range: "A1:B4" }]);
  try {
    const sc = $(".sg-scroll"), x = HW + 82, y = HH + 14;
    const finger = (t) => ({ pointerType: "touch", pointerId: 1, button: 0, clientX: x, clientY: y, offsetX: x, offsetY: y, timeStamp: t, target: sc, preventDefault() {}, stopPropagation() {} });
    X().setSel(0, 0);
    sc.dispatchEvent({ type: "pointerdown", ...finger(100) });
    sc.dispatchEvent({ type: "pointerup", ...finger(170) });
    fire("pointerup", finger(170));
    await sleep(20);
    assert.ok($(".sx-editor").hidden, "the heading isn't being typed in");
    assert.match($("dialog.sx-filter")?.textContent || "", /Filter by Region/);
  } finally { await p.stop(); }
});
