// The quiet line after an import, on the page: what a fix changed stays to be seen ("Changed:" and a mark in each changed
// cell) until the line is closed; the marks move up with rows taken out above them, and a fix undone is no longer said.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, until, $, click } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";
import { MESSY_OPS } from "./messy-sales.mjs";

after(() => setTimeout(() => process.exit(), 50));
const El = document.createElement("div").constructor;
Object.assign(El.prototype, { showModal() {}, close() { for (const fn of this._listeners?.get("close") || []) fn({}); } });

const line = () => $(".sx-tidy");
const said = () => line().textContent.replace(/\s+/g, " ").trim();
const press = (words) => click([...line().querySelectorAll("button")].find((b) => b.textContent.trim() === words));

test("a cleanup can be seen afterwards: what changed and where, marked in the cells, gone when the line is closed", async () => {
  const rows = [["Shop", "City", "Sales"], ["A", "Utrecht", 10], ["B", "Delft", 20], ["B", "Delft", 20], ["C", " Breda", 30], ["D", "Assen", 40]];
  const p = await openSheet([{ op: "cells.set", at: "A1", values: rows }], { before: (a) => sessionStorage.setItem(`oa-tidy:${a.id}`, "1") });
  const marks = () => hooks.X.G.tidyMarks();
  try {
    await until(() => line() && !line().hidden && /Spaces around/.test(said()));
    press("Take them off");
    await until(() => /Changed: took the spaces off B5\./.test(said()));
    assert.equal(line().querySelector("[data-at]").dataset.at, "B5");
    assert.deepEqual(marks(), [[4, 1]]);
    // the repeated row 4 goes: the space fix's cell is B4 now
    press("Remove it");
    await until(() => /Changed: took the spaces off B4; removed row 4, a repeat\./.test(said()));
    assert.deepEqual(marks(), [[3, 1]]);
    // two fixes one right after the other: the newest one's Undo only (an older one couldn't undo, and lay over the line)
    assert.equal([...document.querySelectorAll(".toast")].filter((t) => /Undo/.test(t.textContent)).length, 1);
    // Undo brings the row back: that fix is no longer said, and the mark goes back down with the row
    hooks.X.undo();
    await until(() => /Changed: took the spaces off B5\./.test(said()) && /there twice/.test(said()));
    assert.deepEqual(marks(), [[4, 1]]);
    press("Remove it");
    await until(() => /removed row 4/.test(said()));
    assert.equal(line().hidden, false, "it stays while there is something changed to see");
    click(line().querySelector(".sx-tidy-x"));
    assert.equal(line().hidden, true);
    assert.deepEqual(marks(), []);
  } finally { await p.stop(); }
});

test("names written two ways and a date kept as text are on the line after an import, each one click that asks first", async () => {
  const p = await openSheet(MESSY_OPS, { before: (a) => sessionStorage.setItem(`oa-tidy:${a.id}`, "1") });
  const ask = () => [...document.querySelectorAll("dialog")].find((d) => /\?/.test(d.textContent));
  try {
    await until(() => line() && !line().hidden && /written another way/.test(said()) && /kept as text \(“28-03-2026”\)/.test(said()));
    press("Write them one way");
    await until(() => ask() && /Write the names one way\?/.test(ask().textContent));
    assert.match(ask().textContent, /“north” \(B13\) becomes North/);
    click([...ask().querySelectorAll("button")].find((b) => b.textContent.trim() === "Write them one way"));
    await until(async () => (await p.cells()).B13 === "North");
    assert.deepEqual([(await p.cells()).B21, (await p.cells()).B26], ["East", "West"]);
    press("Make it a date");
    await until(() => ask() && /Make it a date\?/.test(ask().textContent) && /becomes 3\/28\/2026/.test(ask().textContent));
    click([...ask().querySelectorAll("button")].find((b) => b.textContent.trim() === "Make it a date"));
    await until(async () => typeof (await p.cells()).A15 === "number");
    await until(() => /made dates of A15/.test(said()), 3000).catch(() => {});
    assert.match(said(), /Changed: wrote one way B13, B21 and B26; made dates of A15\./);
  } finally { await p.stop(); }
});

test("a fix pressed while the rows have just moved goes to the cells where they are now, never to the ones that were there", async () => {
  const rows = [["Shop", "City", "Sales"], ["A", "Utrecht", 10], ["B", "Delft", 20], ["C", " Breda", 30], ["D", "Assen", 40], ["E", "Zwolle", 50]];
  const p = await openSheet([{ op: "cells.set", at: "A1", values: rows }], { before: (a) => sessionStorage.setItem(`oa-tidy:${a.id}`, "1") });
  try {
    await until(() => line() && !line().hidden && /Spaces around/.test(said()));
    // two rows go in above it, and the line hasn't looked again yet
    (await p.agent([{ op: "rows.insert", at: 3, count: 2 }])).hear();
    await until(() => hooks.X.G.engine.value("s1", 5, 1) === " Breda", 3000);
    press("Take them off");
    await until(async () => (await p.cells()).B6 === "Breda");
    const now = await p.cells();
    assert.deepEqual([now.B2, now.B4, now.B5, now.B7, now.B8], ["Utrecht", undefined, "Delft", "Assen", "Zwolle"]);
    await until(() => /Changed: took the spaces off B6\./.test(said()));
  } finally { await p.stop(); }
});
