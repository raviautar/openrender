// Data validation on the page: the window sets it, what doesn't fit is refused with the reason and stays to be corrected,
// what is pasted goes in and is marked, and one Undo takes the check away.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, until, sleep, click, key, type, $ } from "./sheet-page.mjs";
import { HW, HH } from "../viewer/sheet-grid.js";
import { hooks } from "../viewer/sheet.js";

after(() => setTimeout(() => process.exit(), 50));
const X = () => hooks.X;
const item = (w) => [...document.querySelectorAll(".menu button")].find((b) => (b.querySelector(".label") || b).textContent.trim() === w);
const press = (el) => el.dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {} });
const toasts = () => [...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" | ");
const VALUES = [["Name", "Hours"], ["Ada", 38], ["Ben", 40], ["Cas", 140]];

test("hours from 0 to 60: set in the window, 99 refused, 45 taken, 140 marked, one Undo", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: VALUES }]);
  try {
    X().setSel(1, 1, { range: { r1: 1, c1: 1, r2: 3, c2: 1 } });
    click(X().grid.scroller, "contextmenu", { clientX: HW + 92 + 40, clientY: HH + 23 + 10 });
    await sleep(10); press(item("Cell type")); await sleep(10); press(item("Data validation")); await sleep(10);
    const d = $("dialog.sx-check");
    assert.equal(d.querySelector(".at").value, "B2:B4");
    d.querySelector(".holds").value = "whole"; d.querySelector(".op").value = "between"; d.querySelector(".no").checked = true;      // (the fake page's lists and boxes have no value of their own)
    d.querySelector(".v1").value = "0"; d.querySelector(".v2").value = "60";
    press([...d.querySelectorAll("button")].find((b) => b.textContent === "Save")); await sleep(20);
    assert.match(toasts(), /1 cell doesn't fit, marked in red/);
    assert.deepEqual([1, 2, 3].map((r) => X().checks.says(r, 1).fits), [true, true, false]);
    X().setSel(2, 1);
    type("B3", "99"); await sleep(20);
    assert.match(toasts(), /B3 takes a whole number from 0 to 60\./);
    assert.ok(!$(".sx-editor").hidden, "it stays to be corrected");
    assert.equal((await p.cells()).B3, 40);
    $(".sx-editor textarea").value = "45"; key($(".sx-editor textarea"), "Enter");
    await until(async () => (await p.cells()).B3 === 45);
    const rules = async () => ((await p.model()).sheets.s1.cf || []).filter((r) => r.rule?.kind === "check").length;
    await until(async () => (await rules()) === 1);
    X().undo(); X().undo();
    await until(async () => (await rules()) === 0);
    assert.equal((await p.cells()).B3, 40);
  } finally { await p.stop(); }
});
