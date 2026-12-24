// A sort whose outside formulas follow their rows, then an agent's edit, then Undo.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, sleep, until, key, click, $ } from "./sheet-page.mjs";
import { HW, HH } from "../viewer/sheet-grid.js";
import { hooks } from "../viewer/sheet.js";

after(() => setTimeout(() => process.exit(), 50));
process.env.OPENRENDER_FSYNC ??= "0";
const X = () => hooks.X;
const go = (cell) => { $(".sx-name").value = cell; key($(".sx-name"), "Enter"); };
const item = (w) => [...document.querySelectorAll(".menu button")].find((b) => (b.querySelector(".label") || b).textContent.trim() === w);
const press = (el) => el.dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {} });
const sortB = async () => {
  go("B3");
  click(X().grid.scroller, "contextmenu", { clientX: HW + 92 + 40, clientY: HH + 2 * 23 + 10 });
  await sleep(10);
  press(item("Sort")); await sleep(10);
  press(item("Sort by column B: Smallest first"));
  await sleep(50);
};
const start = () => openSheet([
  { op: "cells.set", at: "A1", values: [["Name", "Amount"], ["Cleo", 3], ["Ana", 1], ["Ben", 2], ["Dee", 4]] },
  { op: "sheet.add", name: "Other", id: "s2" }, { op: "cells.set", sheet: "s2", at: "A1", values: [["=Sheet1!A4"]] },
]);

test("A: sort follows; the agent then edits the followed formula; Undo: it still reads Ben", async () => {
  const p = await start();
  try {
    await sortB();
    assert.equal(X().G.model.sheets.s2.cells.A1.f, "=Sheet1!A3");
    await until(async () => (await p.cells("s2")).A1 === "=Sheet1!A3");
    const { hear } = await p.agent([{ op: "cells.set", sheet: "s2", at: "A1", values: [['=Sheet1!A3&"!"']] }]);
    hear(); await sleep(300);
    assert.equal(X().G.engine.value("s2", 0, 0), "Ben!");
    X().undo(); await sleep(300);
    await until(async () => (await p.cells()).A4 === "Ben");
    const server = (await p.cells("s2")).A1;
    console.log("after undo, server Other!A1 =", server, " page shows", X().G.engine.value("s2", 0, 0));
    assert.equal(X().G.engine.value("s2", 0, 0), "Ben!", "the agent's formula still reads Ben's row");
    X().redo(); await sleep(300);
    await until(async () => (await p.cells()).A3 === "Ben");
    assert.equal(X().G.engine.value("s2", 0, 0), "Ben!", "after Redo too");
    assert.equal((await p.cells("s2")).A1, '=Sheet1!A3&"!"');
  } finally { await p.stop(); }
});

test("B: sort follows; the agent writes a new formula on a sorted row; Undo: it still reads what it read", async () => {
  const p = await start();
  try {
    await sortB();
    await until(async () => (await p.cells()).A2 === "Ana");
    const { hear } = await p.agent([{ op: "cells.set", sheet: "s2", at: "B1", values: [["=Sheet1!A2"]] }]);
    hear(); await sleep(300);
    assert.equal(X().G.engine.value("s2", 0, 1), "Ana");
    X().undo(); await sleep(300);
    await until(async () => (await p.cells()).A3 === "Ana");
    console.log("after undo, Other!B1 =", (await p.cells("s2")).B1, " shows", X().G.engine.value("s2", 0, 1));
    assert.equal(X().G.engine.value("s2", 0, 1), "Ana", "the agent's formula still reads Ana");
  } finally { await p.stop(); }
});

test("C: the agent writes a formula on the server before the page's sort lands; Undo: it reads what the agent meant", async () => {
  const p = await start();
  try {
    await p.agent([{ op: "cells.set", sheet: "s2", at: "B1", values: [["=Sheet1!A2"]] }]);   // Cleo, not heard yet
    await sortB();
    await until(async () => (await p.cells()).A2 === "Ana");
    const after = (await p.cells("s2")).B1;
    console.log("after sort on server, Other!B1 =", after);
    X().undo(); await sleep(500);
    await until(async () => (await p.cells()).A2 === "Cleo");
    const m = await p.model();
    console.log("after undo on server, Other!B1 =", m.sheets.s2.cells.B1.f, "A-col", ["A2","A3","A4","A5"].map((a) => m.sheets.s1.cells[a].v));
    const row = Number(m.sheets.s2.cells.B1.f.match(/\d+$/)[0]);
    assert.equal(m.sheets.s1.cells["A" + row].v, "Cleo", "the agent's formula reads Cleo, as it was written");
  } finally { await p.stop(); }
});

test("D: the Sorted line's Undo after another step takes nothing back; after Undo of that step it takes the sort", async () => {
  const p = await start();
  try {
    await sortB();
    const t = [...document.querySelectorAll(".toast")].find((x) => /^Sorted\./.test(x.textContent));
    const undoBtn = [...t.querySelectorAll("button")].find((b) => b.textContent === "Undo");
    X().apply([{ op: "cells.set", at: "D2", values: [["typed"]] }]);
    press(undoBtn); await sleep(200);
    assert.equal(X().G.model.sheets.s1.cells.A2.v, "Ana", "still sorted");
    assert.equal(X().G.model.sheets.s1.cells.D2.v, "typed", "the later step stays");
    console.log("D: toasts now:", [...document.querySelectorAll(".toast")].map((x) => x.textContent).join(" | "));
  } finally { await p.stop(); }
});

test("D: the Sorted line's Undo after another step takes nothing back, and a line says why", async () => {
  const p = await start();
  try {
    await sortB();
    const t = [...document.querySelectorAll(".toast")].find((x) => /^Sorted\./.test(x.textContent));
    const undoBtn = [...t.querySelectorAll("button")].find((b) => b.textContent === "Undo");
    X().apply([{ op: "cells.set", at: "D2", values: [["typed"]] }]);
    press(undoBtn); await sleep(200);
    assert.equal(X().G.model.sheets.s1.cells.A2.v, "Ana", "still sorted");
    assert.equal(X().G.model.sheets.s1.cells.D2.v, "typed", "the later step stays");
    assert.ok([...document.querySelectorAll(".toast")].some((x) => /^Couldn't undo that: something changed since/.test(x.textContent)), "a line says why");
  } finally { await p.stop(); }
});
