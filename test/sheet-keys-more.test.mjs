// The keys people bring from Excel and Google Sheets to a sheet: selecting to the ends, going round inside a selection,
// rows and columns put in and taken out, number formats, tabs, the cell's own list, its menu. Made-up numbers.
// (AutoSum: test/sheet-autosum.test.mjs)
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, sleep, until, key, click, fire, $ } from "./sheet-page.mjs";
import { pressKey } from "./fake-dom.mjs";
import { hooks } from "../viewer/sheet.js";
import { closeMenu } from "../viewer/ui.js";
import { addr } from "../viewer/sheet-formula.js";

Object.defineProperty(globalThis, "navigator", { configurable: true, value: { platform: "MacIntel", userAgent: "node" } });
after(() => setTimeout(() => process.exit(), 50));
process.env.OPENRENDER_FSYNC ??= "0";
const X = () => hooks.X, S = () => X().G.sheet(), f = (a) => { const c = S().cells[a]; return c ? c.f ?? c.v : undefined; };
const go = (cell) => { $(".sx-name").value = cell; key($(".sx-name"), "Enter"); };
const sink = () => $(".sx-sink"), ed = () => $(".sx-editor textarea"), name = () => $(".sx-name").value;
const at = () => addr(X().G.sel.r, X().G.sel.c);
const press = (k, code, x = {}) => key(sink(), k, { code, ...x });
const cmd = { metaKey: true }, opt = { altKey: true }, shift = { shiftKey: true };
const typeIn = (text, then, x) => { key(sink(), text[0]); ed().value = text; key(ed(), then, x); };
const stops = (n, k, x = {}) => Array.from({ length: n }, () => { key(sink(), k, x); return at(); });

test("Shift+Home and Shift+End select to the ends of the row, with ⌘ to the first and the last cell", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [[1, 2, 3, 4, 5], [1, 2, 3, 4, 5], [1, 2, 3, 4, 5]] }]);
  try {
    go("C2"); press("Home", "Home", shift);
    assert.equal(name(), "A2:C2");
    assert.equal(at(), "C2", "from the cell it began at");
    press("End", "End", shift);
    assert.equal(name(), "C2:E2");
    go("C2"); press("Home", "Home", { ...shift, ...cmd });
    assert.equal(name(), "A1:C2");
    press("End", "End", { ...shift, ...cmd });
    assert.equal(name(), "C2:E3");
    go("C2"); press("Home", "Home");
    assert.equal(name(), "A2");
  } finally { await p.stop(); }
});

test("Enter and Tab go round inside the cells selected, also after typing", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["x"]] }]);
  try {
    go("B2:C3");
    assert.deepEqual(stops(4, "Enter"), ["B3", "C2", "C3", "B2"]);
    assert.deepEqual(stops(4, "Enter", shift), ["C3", "C2", "B3", "B2"]);
    assert.deepEqual(stops(4, "Tab"), ["C2", "B3", "C3", "B2"]);
    assert.deepEqual(stops(4, "Tab", shift), ["C3", "B3", "C2", "B2"]);
    assert.ok(!X().G.editing);
    assert.equal(name(), "B2:C3", "still selected");
    typeIn("1", "Enter");
    assert.equal(at(), "B3");
    typeIn("2", "Enter");
    assert.equal(at(), "C2");
    typeIn("3", "Tab");
    assert.equal(at(), "B3", "Tab goes along the rows: after C2 comes B3");
    typeIn("4", "Enter", shift);
    assert.equal(at(), "B2");
    assert.deepEqual(["B2", "B3", "C2", "C3"].map(f), [1, 4, 3, undefined]);
  } finally { await p.stop(); }
});

test("round past hidden rows and what lies under a merged cell, and through two blocks; one cell, also a merged one, goes on as before", async () => {
  const p = await openSheet([{ op: "rows.hide", at: 4, hidden: true }, { op: "merge", range: "E2:F2" }]);
  try {
    go("B3:C5");
    for (const n of ["1", "2", "3"]) typeIn(n, "Enter");
    assert.deepEqual(["B3", "B4", "B5", "C3"].map(f), [1, undefined, 2, 3], "row 4 is hidden");
    assert.equal(at(), "C5");
    go("E1:F2");
    assert.deepEqual(stops(4, "Tab"), ["F1", "E2", "E1", "F1"]);
    X().setSel(0, 0); X().setSel(1, 0, { extend: true });
    X().setSel(9, 3, { add: true });
    assert.deepEqual(stops(3, "Enter"), ["A1", "A2", "D10"]);
    go("E2");
    key(sink(), "Enter");
    assert.ok(X().G.editing, "a merged cell alone: Enter opens it");
    key(ed(), "Escape");
    go("A8");
    typeIn("5", "Enter");
    assert.equal(at(), "A9");
  } finally { await p.stop(); }
});

test("rows a filter hides, and my own order of the rows: round the ones I see, as I see them", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["K", "N"], ["c", 1], ["a", 2], ["b", 3], ["d", 4]] }, { op: "table.add", range: "A1:B5", id: "t1" }]);
  try {
    const t = () => S().tables[0];
    X().mine.set(t(), { sort: [{ col: "A" }] }, "me");
    X().setSel(X().G.order.row(1), 1); X().setSel(X().G.order.row(3), 1, { extend: true });
    assert.deepEqual(Array.from({ length: 3 }, () => { key(sink(), "Enter"); return f("A" + (X().G.sel.r + 1)); }), ["b", "c", "a"]);
    X().mine.leave();
    X().mine.set(t(), { col: "A", filter: { values: ["a", "d"] } }, "me");
    go("B3:B5");
    assert.deepEqual(stops(2, "Enter"), ["B5", "B3"]);
    X().mine.leave();
  } finally { await p.stop(); }
});

test("⌘A: the block around the cell, then everything", async () => {
  const p = await openSheet([{ op: "cells.set", at: "B2", values: [["Name", "Cost"], ["a", 1], ["b", 2]] }, { op: "cells.set", at: "F2", values: [["far"]] }]);
  try {
    const all = () => X().G.sel.ranges[0].r2 > 1e6 && X().G.sel.ranges[0].c2 > 16000;
    go("C3"); press("a", "KeyA", cmd);
    assert.equal(name(), "B2:C4");
    assert.equal(at(), "C3");
    press("a", "KeyA", cmd);
    assert.ok(all());
    press("a", "KeyA", cmd);
    assert.ok(all(), "stays all of it");
    go("J20"); press("a", "KeyA", cmd);
    assert.ok(all(), "nothing around it: everything at once");
  } finally { await p.stop(); }
});

test("⇧⌘; the time now, ⌘; the day, by the sign on the key wherever it is; ⇧⌘X strikes through", async () => {
  const p = await openSheet([]);
  try {
    go("A1"); press(":", "Semicolon", { ...cmd, ...shift });
    assert.match(ed().value, /^\d{1,2}:\d{2} [AP]M$/);
    key(ed(), "Enter");
    assert.equal(S().cells.A1.fmt, "h:mm AM/PM");
    assert.ok(S().cells.A1.v >= 0 && S().cells.A1.v < 1);
    go("A2"); press(";", "Comma", { ...cmd, ...shift });      // a German keyboard: ; is on Shift+,
    assert.match(ed().value, /^\d{1,2}\/\d{1,2}\/\d{4}$/);
    key(ed(), "Escape");
    go("A1"); press("X", "KeyX", { ...cmd, ...shift });
    await sleep(0);
    assert.equal(S().cells.A1.s.st, true);
    press("X", "KeyX", { ...cmd, ...shift });
    await sleep(0);
    assert.equal(S().cells.A1.s?.st, undefined);
    X().apply([{ op: "book.update", locale: "de-DE" }]);
    go("A3"); press(":", "Period", { ...cmd, ...shift });
    assert.match(ed().value, /^\d{2}:\d{2}$/);
    key(ed(), "Enter");
    assert.ok(S().cells.A3.v < 1 && S().cells.A3.fmt);
  } finally { await p.stop(); }
});

test("⌥⌘= puts in as many rows or columns as are selected, ⌥⌘- takes them out; only a protected cell in them asks", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: Array.from({ length: 6 }, (_, i) => [i + 1, `=A${i + 1}*2`, "c", "d"]) }]);
  try {
    const col = (c, n) => Array.from({ length: n }, (_, i) => f(c + (i + 1)));
    const more = () => press("≠", "Equal", { ...cmd, ...opt }), less = async () => { press("–", "Minus", { ...cmd, ...opt }); await sleep(0); };
    go("B2:B3"); more();
    assert.deepEqual(col("A", 8), [1, undefined, undefined, 2, 3, 4, 5, 6], "cells selected: rows");
    assert.equal(f("B4"), "=A4*2");
    await less();
    assert.deepEqual(col("A", 7), [1, 2, 3, 4, 5, 6, undefined]);
    X().setSel(0, 1, { range: { r1: 0, c1: 1, r2: 1048575, c2: 2 } });
    more();
    assert.deepEqual(["B1", "C1", "D1", "E1"].map(f), [undefined, undefined, "=A1*2", "c"], "two columns selected: two columns");
    await less();
    assert.deepEqual(["B1", "C1", "D1"].map(f), ["=A1*2", "c", "d"]);
    // rows picked one by one with ⌘: all of them go
    X().setSel(1, 0, { range: { r1: 1, c1: 0, r2: 1, c2: 16383 } });
    X().setSel(4, 0, { range: { r1: 4, c1: 0, r2: 4, c2: 16383 }, add: true });
    await less();
    assert.deepEqual(col("A", 5), [1, 3, 4, 6, undefined]);
    assert.equal(document.querySelector("dialog"), null, "no question");
    X().undo();
    assert.deepEqual(col("A", 6), [1, 2, 3, 4, 5, 6]);
    await until(async () => (await p.cells()).A6 === 6);
    go("A3"); press("¿", "Minus", { ...cmd, ...opt });       // ß on a German keyboard, where an American one has the minus
    await sleep(5);
    assert.deepEqual(col("A", 6), [1, 2, 3, 4, 5, 6], "another sign on that key deletes nothing");
    X().apply([{ op: "protect.range", range: "D3", on: true }]);
    go("A3"); press("–", "Minus", { ...cmd, ...opt });
    await until(() => document.querySelector("dialog.oa-dialog"));
    click(document.querySelector('dialog.oa-dialog [value="no"]'));
    await sleep(5);
    assert.equal(f("A3"), 3);
  } finally { await p.stop(); }
});

test("⌃⇧1 to 6 say how the numbers show, in the sheet's own money and dates", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [[1234.5], [0.25]] }]);
  try {
    go("A1:A2");
    const by = async (n) => { press("!@#$%^"[n - 1], "Digit" + n, { ctrlKey: true, shiftKey: true }); await sleep(0); return ["A1", "A2"].map((a) => S().cells[a].fmt); };
    for (const [i, fmt] of ["#,##0.00", "h:mm AM/PM", "m/d/yyyy", "$#,##0.00", "0%", "0.00E+00"].entries()) assert.deepEqual(await by(i + 1), [fmt, fmt]);
    X().apply([{ op: "book.update", locale: "nl-NL" }]);
    assert.equal((await by(4))[0], "€#,##0.00");
    assert.equal((await by(3))[0], "d-m-yyyy");
  } finally { await p.stop(); }
});

test("⌥↓ and ⌥↑ or ⌃Page Down and Up go along the tabs, past the hidden ones; on a dropdown, a date or a filter ⌥↓ opens it", async () => {
  const p = await openSheet([
    { op: "sheet.add", name: "Feb", id: "s2" }, { op: "sheet.add", name: "Mar", id: "s3" }, { op: "sheet.hide", sheet: "s2", hidden: true },
    { op: "cells.set", at: "A1", values: [["Status", "Cost"], ["Done", 3], ["Open", 4]] }, { op: "table.add", range: "A1:B3", id: "t1", own: true },
    { op: "cells.format", range: "A2:A3", type: "dropdown", options: ["Open", "Done"] }, { op: "cells.format", range: "D1", type: "date" }, { op: "cells.set", at: "D1", values: [["2026-12-30"]] },
  ]);
  try {
    const down = () => press("ArrowDown", "ArrowDown", opt), sid = () => X().G.sid;
    go("B2"); down();
    assert.equal(sid(), "s3");
    down();
    assert.equal(sid(), "s3", "the last one");
    press("ArrowUp", "ArrowUp", opt);
    assert.equal(sid(), "s1");
    press("PageDown", "PageDown", { ctrlKey: true });
    assert.equal(sid(), "s3");
    press("PageUp", "PageUp", { ctrlKey: true });
    assert.equal(sid(), "s1");
    go("A2"); down();
    assert.equal(sid(), "s1", "a dropdown opens, the tab stays");
    assert.equal(document.activeElement.querySelector(".label").textContent, "Done", "on the one it has");
    closeMenu(true);
    go("A3"); down();
    click([...document.querySelectorAll(".menu button")].find((b) => b.querySelector(".label")?.textContent === "Done"));
    await until(() => f("A3") === "Done");
    go("B1"); down();
    assert.match(document.querySelector("dialog.sx-filter h2").textContent, /Cost/);
    click(document.querySelector('dialog.sx-filter [value="no"]'));
    go("D1"); down();
    assert.equal(document.activeElement.dataset.d, "30");
    const arrow = (k) => $(".sx-date")._listeners.get("keydown").forEach((fn) => fn({ key: k, target: document.activeElement, preventDefault() {}, stopPropagation() {} }));
    arrow("ArrowRight"); arrow("ArrowRight");
    assert.equal(document.activeElement.dataset.d, "1");
    assert.match($(".sx-date .sx-dhead").textContent, /January 2027/);
    click(document.activeElement);
    await until(() => X().shown(0, 3).text.includes("2027"));
  } finally { await p.stop(); }
});

test("⇧F10 and the menu key open the cell's menu with its first row in focus; ⌃` shows the formulas; ⌘⌫ scrolls to the cell and empties nothing", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [[1, "=A1*2"]] }]);
  try {
    for (const [k, x] of [["F10", shift], ["ContextMenu", {}]]) {
      go("B1"); press(k, k, x);
      const m = $(".menu:not(.sx-suggest)");
      assert.ok(m && [...m.querySelectorAll("button")].some((b) => /Paste special/.test(b.textContent)), k);
      assert.equal(document.activeElement, m.querySelector("button"), k);
      closeMenu(true);
      assert.equal(document.activeElement, sink(), "the keys go back to the grid");
    }
    press("`", "Backquote", { ctrlKey: true });
    assert.equal(X().G.showFormulas, true);
    press("`", "Backquote", { ctrlKey: true });
    assert.equal(X().G.showFormulas, false);
    const sc = $(".sg-scroll");
    go("A1"); sc.scrollTop = 5000; sc.scrollLeft = 900;
    press("Backspace", "Backspace", cmd);
    assert.deepEqual([sc.scrollTop, sc.scrollLeft], [0, 0]);
    assert.equal(f("A1"), 1);
    press("Backspace", "Backspace");
    await sleep(0);
    assert.equal(f("A1"), undefined);
  } finally { await p.stop(); }
});

test("none of them fire while a cell is typed in", async () => {
  const p = await openSheet([{ op: "sheet.add", name: "Two", id: "s2" }, { op: "cells.set", at: "A1", values: [[1], [2]] }]);
  try {
    go("A1"); key(sink(), "x"); ed().value = "x"; ed().focus();
    const both = { ...cmd, ...opt };
    for (const [k, code, x] of [["≠", "Equal", opt], ["≠", "Equal", both], ["–", "Minus", both], ["√", "KeyV", both], ["!", "Digit1", { ctrlKey: true, shiftKey: true }], ["X", "KeyX", { ...cmd, ...shift }], ["`", "Backquote", { ctrlKey: true }], ["Backspace", "Backspace", cmd], [":", "Semicolon", { ...cmd, ...shift }], ["F10", "F10", shift], ["PageDown", "PageDown", { ctrlKey: true }]]) {
      const e = pressKey(document, k, { code, ...x }, { target: ed() });
      assert.equal(e.defaultPrevented, false, code);
      assert.ok(X().G.editing, code);
      assert.equal(ed().value, "x", code);
      assert.equal($(".menu:not(.sx-suggest)"), null, code);
    }
    key(ed(), "Escape");
    assert.deepEqual([f("A1"), f("A2"), S().cells.A1.fmt, S().cells.A1.s, X().G.sid, !!X().G.showFormulas], [1, 2, undefined, undefined, "s1", false]);
  } finally { await p.stop(); }
});

test("after a click on the bar at the bottom left the keys with the page, they still reach the grid", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [[1], [2]] }]);
  const el = sink(), was = el.dispatchEvent;
  try {
    go("A1");
    fire("pointerdown", { target: $(".sx-dock") });
    globalThis.getSelection ??= () => ({ isCollapsed: true });
    globalThis.KeyboardEvent ??= class { constructor(type, o) { Object.assign(this, { type, ...o }); } };
    const sent = [];
    el.dispatchEvent = (e) => sent.push([e.key, e.code, !!e.altKey, !!e.metaKey]);
    for (const x of [{ key: "≠", code: "Equal", altKey: true }, { key: "X", code: "KeyX", metaKey: true, shiftKey: true }]) { document.activeElement = document.body; fire("keydown", { stopImmediatePropagation() {}, ...x }); }
    assert.deepEqual(sent, [["≠", "Equal", true, false], ["X", "KeyX", false, true]]);
  } finally { el.dispatchEvent = was; await p.stop(); }
});
