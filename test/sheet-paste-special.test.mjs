// Paste special (the cell menu under Paste): formulas only, formats only, transposed, column widths, and add, subtract,
// multiply and divide onto the cells there; and a copied cell pasted over a bigger selection fills it. Made-up numbers.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { parseAddr } from "../viewer/sheet-formula.js";
import { turnFormula } from "../viewer/sheet-turn.js";
import { openSheet, sleep, until, key, click, button, $ } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

after(() => setTimeout(() => process.exit(), 50));
process.env.OPENRENDER_FSYNC ??= "0";
const X = () => hooks.X, S = () => X().G.model.sheets.s1, f = (a) => { const c = S().cells[a]; return c ? c.f ?? c.v : undefined; };
const val = (a) => { const p = parseAddr(a); return X().G.engine.value("s1", p.r, p.c); };
const go = (cell) => { $(".sx-name").value = cell; key($(".sx-name"), "Enter"); };
const board = {};
// the browser's clipboard for the page: what was copied is read back, as text and as HTML
Object.defineProperty(globalThis.navigator, "clipboard", { configurable: true, value: { read: async () => ["text/html", "text/plain"].filter((t) => board[t] != null).length ? [{ types: Object.keys(board), getType: async (t) => ({ text: async () => board[t] }) }] : [], write: async () => {} } });
globalThis.DOMParser ??= class { parseFromString(html) { const d = document.createElement("div"); d.innerHTML = html; return { querySelector: (q) => { const t = d.querySelector(q); if (t) t.rows = [...t.querySelectorAll("tr")].map((tr) => Object.assign(tr, { cells: [...tr.querySelectorAll("td")] })); return t; } }; } };
const clip = (type) => { document.activeElement = $(".sx-sink"); for (const k of Object.keys(board)) if (type !== "paste") delete board[k]; for (const fn of document._listeners.get(type)) fn({ preventDefault() {}, clipboardData: { setData: (t, v) => { board[t] = v; }, getData: (t) => board[t] || "" } }); };
const copy = (range) => { go(range); clip("copy"); };
const special = async (how, range) => { go(range); await X().pasteSel(how); await sleep(0); };
const said = () => [...document.querySelectorAll(".toast")].at(-1)?.textContent || "";
const same = async (p, cells) => { await until(async () => { const c = await p.cells(); return cells.every((a) => c[a] === f(a)); }); };

test("a formula turned with its block, by Excel's rule: two left is two up, $A$1 stays, a whole column is a row", () => {
  const turn = (text, from, to) => turnFormula(text, parseAddr(from), parseAddr(to));
  // Worked by hand: A1:D4 (things down, months across, totals beside and under them) turned to F1. The total beside a row,
  // D2 =SUM(B2:C2), is in G4 under G2:G3 now; the one under a column, B4 =SUM(B2:B3), is in I2 beside G2:H2.
  assert.equal(turn("=SUM(B2:C2)", "D2", "G4"), "=SUM(G2:G3)");
  assert.equal(turn("=SUM(B2:B3)", "B4", "I2"), "=SUM(G2:H2)");
  // price times number beside them (C2) turned to F5: they are above it now
  assert.equal(turn("=A2*B2", "C2", "F5"), "=F3*F4");
  assert.equal(turn("=A2*$H$1", "C2", "F5"), "=F3*$H$1");
  assert.equal(turn("=Rates!B2+1", "B2", "D9"), "=Rates!D9+1");
  assert.equal(turn("=SUM(A:A)", "C1", "E7"), "=SUM(5:5)");
  assert.equal(turn("=A2", "C2", "F1"), "=#REF!", "above the first row there is nothing");
  assert.equal(turn('="A2 "&A2', "C2", "F5"), '="A2 "&F3', "words stay");
  // fixed one way: the cells they read stay the ones they read
  assert.equal(turn("=$A2*B$1", "B2", "G2"), "=$A2*B$1");
  assert.equal(turn("=SUM($B$2:B5)", "C5", "G9"), "=SUM($B$2:B5)");
});

test("Formulas only, Formats only: each its half of the cell, the rest stays, one Undo each", async () => {
  const p = await openSheet([
    { op: "cells.set", at: "A1", values: [[10, "=A1*2"], [20, "=A2*2"], ["note", null]] },
    { op: "cells.format", range: "A1:B2", fmt: "$#,##0.00", style: { b: true, fill: "#fff3b0" } },
    { op: "cells.set", at: "D1", values: [["was", "old"], [5, 6], [7, 8]] }, { op: "cells.format", range: "D1:E3", fmt: "0.0", style: { i: true } },
  ]);
  try {
    copy("A1:B3");
    await special("formulas", "D1");
    assert.deepEqual(["D1", "E1", "D2", "E2", "D3", "E3"].map(f), [10, "=D1*2", 20, "=D2*2", "note", undefined]);
    assert.deepEqual([S().cells.E1.fmt, S().cells.E1.s], ["0.0", { i: true }]);
    assert.equal($(".sx-name").value, "D1:E3", "the cells pasted are selected");
    await same(p, ["D1", "E1", "E3"]);
    X().undo();
    assert.deepEqual(["D1", "E3"].map(f), ["was", 8]);
    await special("formats", "D1");
    assert.deepEqual(["D1", "E1", "D2", "E3"].map(f), ["was", "old", 5, 8]);
    assert.deepEqual([S().cells.D2.fmt, S().cells.D2.s], ["$#,##0.00", { b: true, fill: "#fff3b0" }]);
    assert.deepEqual([S().cells.D3.fmt, S().cells.D3.s], [undefined, undefined], "a plain cell copied takes the look off");
    await X().settled();
    assert.deepEqual((await p.model()).sheets.s1.cells.D2, S().cells.D2);
    X().undo();
    assert.deepEqual([S().cells.D2.fmt, S().cells.D3.s], ["0.0", { i: true }]);
  } finally { await p.stop(); }
});

test("a look pasted under a column of figures makes no total grow; what a formula shows in ($) is its look", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Cost"], ["$3"], ["$4"]] }, { op: "cells.set", at: "C1", values: [["=SUM(A2:A3)", "=A2+A3"]] }, { op: "cells.set", at: "F1", values: [[1.5]] }]);
  try {
    copy("A2");
    await special("formats", "A4");
    assert.equal(f("C1"), "=SUM(A2:A3)");
    assert.equal(S().cells.D1.fmt, undefined);
    copy("D1");
    await special("formats", "F1");
    assert.match(S().cells.F1.fmt || "", /\$/);
    assert.equal(f("F1"), 1.5);
  } finally { await p.stop(); }
});

test("Transposed: rows are columns, formulas turn, lines too; not over the copied cells", async () => {
  const p = await openSheet([
    { op: "cells.set", at: "A1", values: [["Item", "Jan", "Feb", "Total"], ["Rent", 900, 950, "=SUM(B2:C2)"], ["Food", 300, 280, "=SUM(B3:C3)"]] },
    { op: "cells.format", range: "A1:D1", style: { b: true } }, { op: "cells.borders", range: "A1:D1", kind: "bottom" },
  ]);
  try {
    copy("A1:D3");
    await special("transposed", "F1");
    assert.deepEqual(["F1", "G1", "H1", "F2", "F4", "G2", "H3", "G4", "H4"].map(f), ["Item", "Rent", "Food", "Jan", "Total", 900, 280, "=SUM(G2:G3)", "=SUM(H2:H3)"]);
    assert.deepEqual([val("G4"), val("H4")], [1850, 580]);
    assert.ok(S().cells.F2.s.b && S().cells.F2.s.br && !S().cells.F2.s.bb, "the line under the names is right of them now");
    assert.equal($(".sx-name").value, "F1:H4");
    await same(p, ["G4", "H4", "F4"]);
    X().undo();
    assert.equal(f("F1"), undefined);
    await special("transposed", "C3");
    assert.equal(f("C3"), 280, "nothing written");
    assert.match(said(), /land on the cells you copied/);
    // words from somewhere else turn too
    for (const k of Object.keys(board)) delete board[k];
    board["text/plain"] = "a\tb\n1\t2";
    await special("transposed", "F8");
    assert.deepEqual(["F8", "G8", "F9", "G9"].map(f), ["a", 1, "b", 2]);
  } finally { await p.stop(); }
});

test("Column widths only", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["a", "b", "c"]] }, { op: "cols.resize", at: "A", size: 200 }, { op: "cols.resize", at: "C", size: 44 }, { op: "cols.resize", at: "F", size: 300 }]);
  try {
    copy("A1:C1");
    await special("widths", "E1");
    assert.deepEqual(["E", "F", "G"].map((c) => S().cols[c]?.w), [200, undefined, 44]);
    assert.equal(f("E1"), undefined);
    await X().settled();
    assert.equal((await p.model()).sheets.s1.cols.G.w, 44);
    X().undo();
    assert.deepEqual(["E", "F", "G"].map((c) => S().cols[c]?.w), [undefined, 300, undefined]);
  } finally { await p.stop(); }
});

test("Multiply, Add, Subtract, Divide: one number copied, onto every cell selected; formulas keep counting, words and dates stay, empty is 0", async () => {
  const p = await openSheet([
    { op: "cells.set", at: "A1", values: [[1.21]] },
    { op: "cells.set", at: "C1", values: [["Price", "Day"], [100, "2026-12-10"], [0.1, null], ["=C2+1", null], [null, null], ["n/a", null]] },
    { op: "cells.format", range: "C2:C5", fmt: "0.00" }, { op: "cells.set", at: "A3", values: [[-3], [0], ["word"]] },
  ]);
  try {
    copy("A1");
    await special("multiply", "C1:D6");
    assert.deepEqual(["C1", "C2", "C3", "C4", "C5", "C6", "D2"].map(f), ["Price", 121, 0.121, "=(C2+1)*1.21", 0, "n/a", S().cells.D2.v]);
    assert.equal(X().shown(1, 3).text, "2026-12-10");
    assert.equal(val("C4"), 147.62);
    assert.equal(S().cells.C2.fmt, "0.00");
    await same(p, ["C2", "C3", "C4", "C5"]);
    X().undo();
    assert.deepEqual(["C2", "C4", "C5"].map(f), [100, "=C2+1", undefined]);
    copy("A3");
    await special("add", "C2:C5");
    assert.deepEqual(["C2", "C3", "C4", "C5"].map(f), [97, -2.9, "=(C2+1)+-3", -3]);
    assert.equal(val("C4"), 95);
    X().undo();
    await special("subtract", "C2:C4");
    assert.deepEqual(["C2", "C4"].map(f), [103, "=(C2+1)--3"]);
    assert.equal(val("C4"), 107);
    X().undo();
    await special("divide", "C2:C4");
    assert.deepEqual([f("C2"), f("C4")], [-33.3333333333333, "=(C2+1)/-3"]);
    X().undo();
    copy("A4");
    await special("divide", "C2:C4");
    assert.deepEqual([f("C2"), f("C4")], [100, "=C2+1"]);
    assert.match(said(), /divided by the 0/);
    copy("A5");
    await special("add", "C2:C4");
    assert.equal(f("C2"), 100);
    assert.match(said(), /no numbers in what you copied/);
    // a number copied in another program
    for (const k of Object.keys(board)) delete board[k];
    board["text/plain"] = "2";
    await special("multiply", "C2:C3");
    assert.deepEqual([f("C2"), f("C3")], [200, 0.2]);
  } finally { await p.stop(); }
});

test("rows a filter hides are passed over, and a protected cell asks first", async () => {
  const p = await openSheet([
    { op: "cells.set", at: "A1", values: [["Kind", "Cost"], ["x", 1], ["y", 2], ["x", 3], ["y", 4]] }, { op: "table.add", range: "A1:B5", id: "t1" },
    { op: "filter.set", table: "t1", col: "A", values: ["x"] }, { op: "cells.set", at: "D8", values: [[10]] }, { op: "protect.range", range: "B4", on: true },
  ]);
  try {
    copy("D8");
    go("B2:B4");
    const done = X().pasteSel("multiply");
    await until(() => document.querySelector("dialog.oa-dialog"));
    click(document.querySelector('dialog.oa-dialog [value="yes"]'));
    await done;
    assert.deepEqual(["B2", "B3", "B4", "B5"].map(f), [10, 2, 30, 4]);
    await same(p, ["B2", "B3", "B4"]);
  } finally { await p.stop(); }
});

test("in an order of my own the cells I see are counted with; a copy from an older version turns with its old numbers", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Kind", "Cost"], ["c", 1], ["a", 2], ["b", 3], ["d", 4]] }, { op: "table.add", range: "A1:B5", id: "t1" }, { op: "cells.set", at: "D8", values: [[10]] }]);
  try {
    const old = JSON.parse(JSON.stringify({ book: X().G.model.book, sheets: X().G.model.sheets }));
    copy("D8");
    X().mine.set(X().G.sheet().tables[0], { sort: [{ col: "A" }] }, "me");       // a, b, c, d on the screen
    X().setSel(X().G.order.row(1), 1); X().setSel(X().G.order.row(2), 1, { extend: true });
    await X().pasteSel("add");
    assert.deepEqual(["B2", "B3", "B4", "B5"].map(f), [1, 12, 13, 4], "a and b, wherever they are in the sheet");
    await same(p, ["B2", "B3", "B4"]);
    X().mine.leave();
    await X().showVersion({ id: "v1", at: Date.now() - 60000, author: "You" }, old);
    copy("A2:B4");
    X().closeVersion();
    await special("transposed", "F1");
    assert.deepEqual(["F1", "G1", "H1", "F2", "G2", "H2"].map(f), ["c", "a", "b", 1, 2, 3]);
  } finally { await p.stop(); }
});

test("copied in another window: formats, widths and turned formulas come along; cut cells have no Paste special", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [[5, "=A1*2"]] }, { op: "cells.format", range: "A1", fmt: "0.00", style: { b: true } }, { op: "cols.resize", at: "B", size: 150 }]);
  try {
    copy("A1:B1");
    const theirs = { "text/html": board["text/html"], "text/plain": board["text/plain"] + "\n" };
    copy("H1");
    Object.assign(board, theirs);
    await special("transposed", "D4");
    assert.deepEqual([f("D4"), f("D5"), S().cells.D4.fmt], [5, "=D4*2", "0.00"]);
    await special("formats", "F1");
    assert.deepEqual([S().cells.F1.s, f("F1")], [{ b: true }, undefined]);
    await special("widths", "F1");
    assert.equal(S().cols.G.w, 150);
    go("A1:B1");
    clip("cut");
    await special("transposed", "K1");
    assert.equal(f("K1"), undefined);
    assert.equal(f("A1"), 5);
    assert.match(said(), /Copy them for Paste special/);
  } finally { await p.stop(); }
});

test("one cell copied and pasted over a bigger selection fills it, formulas moving; a block goes in as often as it fits; a merged cell is one", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [[1, "=A1*2"], [2], [3], [4]] }, { op: "merge", range: "F1:G2" }]);
  try {
    copy("B1");
    go("B2:B4"); clip("paste"); await sleep(0);
    assert.deepEqual(["B2", "B3", "B4", "B5"].map(f), ["=A2*2", "=A3*2", "=A4*2", undefined]);
    await same(p, ["B2", "B4"]);
    X().undo();
    assert.equal(f("B3"), undefined);
    copy("A1:A2");
    go("C1:D5"); clip("paste"); await sleep(0);
    assert.deepEqual(["C1", "C2", "C3", "C4", "C5", "D4"].map(f), [1, 2, 1, 2, undefined, 2]);
    go("C1:D3"); await X().pasteSel("values");
    copy("A3");
    go("F1"); clip("paste"); await sleep(0);
    assert.deepEqual(["F1", "G1", "F2", "G2"].map(f), [3, undefined, undefined, undefined]);
  } finally { await p.stop(); }
});

test("the cell menu has them under Paste, in this order", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [[2, 3]] }]);
  try {
    copy("A1");
    go("B1");
    X().menus.cellMenu(50, 50);
    const b = button("Paste special");
    assert.ok(b, "in the menu");
    assert.equal(button("Paste values only"), undefined);
    click(b);
    const sub = [...document.querySelectorAll(".menu.sub button")].map((x) => x.querySelector(".label").textContent.trim());
    assert.deepEqual(sub, ["Values only", "Formulas only", "Formats only", "Transposed", "Column widths only", "Add", "Subtract", "Multiply", "Divide"]);
    click([...document.querySelectorAll(".menu.sub button")].at(-2));
    await until(() => f("B1") === 6);
  } finally { await p.stop(); }
});
