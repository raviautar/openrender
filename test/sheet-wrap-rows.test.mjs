// Rows as high as the wrapped text in them needs (viewer/sheet-grid.js fitRows): when Wrap, Overflow or Clip is chosen, when
// a column's width changes, and when cells are pasted. Letters here are 7 pixels each, so a new column (92 wide) holds 11.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, sleep, until, key, click, fire, button, $ } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";
import { HH, HW } from "../viewer/sheet-grid.js";

after(() => setTimeout(() => process.exit(), 50));
process.env.OPENRENDER_FSYNC ??= "0";
const X = () => hooks.X, rows = () => X().G.sheet().rows || {}, high = (n, size = 10) => Math.ceil(n * (size * 4 / 3) * 1.3 + 8);
const go = (cell) => { $(".sx-name").value = cell; key($(".sx-name"), "Enter"); };
const wrap = async (range, how) => { go(range); click('.sx-dock [data-a="wrap"]'); click(button(how)); await sleep(0); };
const LONG = "one two three four five six";      // three lines of 11, one of 40
const styled = (range) => ({ op: "cells.format", range, style: { wrap: "wrap" } });
const saved = (p, what) => until(async () => what((await p.model()).sheets.s1.rows || {}));
const sc = () => $(".sg-scroll"), mouse = (x, y, t) => ({ pointerType: "mouse", pointerId: 1, button: 0, buttons: 1, clientX: x, clientY: y, offsetX: x, offsetY: y, timeStamp: t, target: sc(), preventDefault() {}, stopPropagation() {} });
const drag = async (x, y, x2, y2) => { sc().dispatchEvent({ type: "pointerdown", ...mouse(x, y, 1000) }); fire("pointermove", mouse(x2, y2, 1050)); fire("pointerup", mouse(x2, y2, 1100)); await sleep(5); };
const twice = async (x, y) => { for (const t of [1000, 1100]) { sc().dispatchEvent({ type: "pointerdown", ...mouse(x, y, t) }); fire("pointerup", mouse(x, y, t + 20)); } await sleep(5); };

test("Wrap makes the rows nobody sized as high as their text, Overflow and Clip give the height back, each with one Undo", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [[LONG, "x"], ["ok", "x"], [LONG, "x"], ["one two\nthree", "x"], [LONG, "x"]] }, { op: "rows.resize", at: 3, size: 40 }]);
  try {
    await wrap("A1:A4", "Wrap");
    const wrapped = { 1: { h: high(3), fit: true }, 3: { h: 40 }, 4: { h: high(2), fit: true } };
    assert.deepEqual(rows(), wrapped, "row 2 has one line, row 3 was sized by hand, row 5 wasn't chosen");
    await saved(p, (r) => r[1]?.h === high(3) && r[1].fit && r[3].h === 40 && !r[2]);
    X().undo();
    assert.deepEqual(rows(), { 3: { h: 40 } });
    assert.equal(X().cell(0, 0).s?.wrap, undefined, "one Undo: the look and the height");
    X().redo();
    assert.deepEqual(rows(), wrapped);
    await wrap("A1:A4", "Overflow");
    assert.deepEqual(rows(), { 3: { h: 40 } });
    await saved(p, (r) => !r[1] && r[3].h === 40);
    X().undo();
    assert.deepEqual(rows(), wrapped);
    await wrap("A1:A2", "Clip");
    assert.deepEqual(rows(), { 3: { h: 40 }, 4: { h: high(2), fit: true } });
  } finally { await p.stop(); }
});

test("two columns wrapped: the row is as high as the longer; a whole column wrapped fits every row; rows a filter hides stay", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Note", "Other"], [LONG, "one two three"], [LONG, "b"], ["short", "b"]] }, { op: "table.add", range: "A1:B4", id: "t1" }]);
  try {
    await wrap("B1:B4", "Wrap");
    assert.deepEqual(rows(), { 2: { h: high(2), fit: true } });
    await wrap("A1:A4", "Wrap");
    assert.deepEqual([rows()[2].h, rows()[3].h, rows()[4]], [high(3), high(3), undefined]);
    await wrap("A1:A4", "Overflow");
    assert.deepEqual(rows(), { 2: { h: high(2), fit: true } }, "as high as the other column still needs");
    X().setSel(0, 0, { range: { r1: 0, c1: 0, r2: 1048575, c2: 0 } });
    click('.sx-dock [data-a="wrap"]'); click(button("Wrap")); await sleep(0);
    assert.deepEqual([rows()[2].h, rows()[3].h], [high(3), high(3)]);
    X().undo();
    X().apply([{ op: "filter.set", table: "t1", col: "B", values: ["one two three"] }]);
    await wrap("A1:A4", "Wrap");
    assert.equal(rows()[2].h, high(3));
    assert.equal(rows()[3]?.h, undefined, "row 3 is hidden: neither wrapped nor made higher");
  } finally { await p.stop(); }
});

test("a column made wider or narrower refits the rows with wrapped text in it, in the same step: dragged, by number, and fitted", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [[LONG, "x"], [LONG, "x"], ["x", LONG]] }, styled("A1:A2"), styled("B3"), { op: "rows.resize", at: 2, size: 40 }]);
  try {
    assert.deepEqual(rows(), { 2: { h: 40 } }, "wrapped before rows were fitted: no height yet");
    await drag(HW + 92, 10, HW + 92 - 30, 10);
    assert.equal(X().grid.colW(0), 62);
    assert.deepEqual(rows(), { 1: { h: high(5), fit: true }, 2: { h: 40 } }, "7 letters a line: one two, three, four, five, six; row 3 has no wrapped text in A");
    await saved(p, (r) => r[1]?.h === high(5));
    X().undo();
    assert.deepEqual([X().grid.colW(0), rows()], [92, { 2: { h: 40 } }], "one Undo");
    X().redo();
    X().setSel(0, 0, { range: { r1: 0, c1: 0, r2: 1048575, c2: 0 } });
    X().menus.headerMenu("col", 5, 5);
    click(button("Resize column"));
    await until(() => document.querySelector("dialog input"));
    document.querySelector("dialog input").value = "300";
    document.querySelector("dialog form, dialog").dispatchEvent({ type: "submit", bubbles: true, preventDefault() {} });
    if (X().grid.colW(0) !== 300) click(button("Resize"));
    await until(() => X().grid.colW(0) === 300);
    assert.deepEqual(rows(), { 2: { h: 40 } }, "wide enough for one line: the height is given back");
    X().undo();
    assert.deepEqual([X().grid.colW(0), rows()[1].h], [62, high(5)]);
    await twice(HW + 62, 10);
    assert.deepEqual([X().grid.colW(0), rows()], [27 * 7 + 14, { 2: { h: 40 } }], "a double-click on the edge");
  } finally { await p.stop(); }
});

test("a row's own Fit to data and a double-click on its edge: as high as its text, following it from then on, also when sized by hand before", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [[LONG], ["x"], ["Title"]] }, styled("A1:A2"), { op: "rows.resize", at: 1, count: 2, size: 90 }, { op: "cells.format", range: "A3", style: { size: 24 } }, { op: "cells.format", range: "A2", style: { size: 12 } }]);
  try {
    await twice(10, HH + 90);
    assert.deepEqual(rows()[1], { h: high(3), fit: true });
    X().undo();
    assert.deepEqual(rows()[1], { h: 90 });
    X().setSel(0, 0, { range: { r1: 0, c1: 0, r2: 2, c2: 16383 } });
    X().menus.headerMenu("row", 5, 5);
    click(button("Fit to data"));
    assert.deepEqual(rows(), { 1: { h: high(3), fit: true }, 3: { h: high(1, 24), fit: true } }, "row 2 has one line, and letters of 12 fit a row as it is");
  } finally { await p.stop(); }
});

test("a cell merged over columns wraps in their whole width; one over several rows leaves their heights alone; a dropdown never wraps", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [[LONG], [LONG], [null], [LONG]] }, { op: "merge", range: "A1:C1" }, { op: "merge", range: "A2:A3" }, { op: "cells.format", range: "A4", type: "dropdown", options: [LONG] }]);
  try {
    await wrap("A1:C1", "Wrap");
    assert.deepEqual(rows(), {}, "276 wide: one line");
    await drag(HW + 184, 10, HW + 124, 10);
    assert.equal(X().grid.colW(1), 32);
    assert.deepEqual(rows(), {}, "216 wide: still one");
    await drag(HW + 92, 10, HW + 32, 10);
    assert.deepEqual(rows(), { 1: { h: high(2), fit: true } }, "156 wide: two");
    await wrap("A2:A4", "Wrap");
    assert.deepEqual(rows(), { 1: { h: high(2), fit: true } });
  } finally { await p.stop(); }
});

test("wrapped cells pasted or filled bring the height along, in the paste's own step", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [[LONG]] }, styled("A1")]);
  try {
    const board = {}, clip = (type) => { document.activeElement = $(".sx-sink"); for (const fn of document._listeners.get(type)) fn({ preventDefault() {}, clipboardData: { setData: (t, v) => { board[t] = v; }, getData: (t) => board[t] || "" } }); };
    go("A1"); clip("copy"); go("A5"); clip("paste");
    await until(() => X().cell(4, 0)?.v === LONG);
    await sleep(0);
    assert.deepEqual(rows()[5], { h: high(3), fit: true });
    X().undo();
    assert.equal(rows()[5], undefined);
    assert.equal(X().cell(4, 0)?.v, undefined);
    go("A1:A3"); key($(".sx-sink"), "d", { metaKey: true });
    await until(() => X().cell(2, 0)?.v === LONG);
    await sleep(0);
    assert.deepEqual([rows()[2]?.h, rows()[3]?.h], [high(3), high(3)]);
  } finally { await p.stop(); }
});
