// What people who know Google Sheets and Excel do without thinking, on a sheet, by hand: found walking a weekend's
// cost and signup list from an empty sheet. Made-up words.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, sleep, until, key, fire, click, $ } from "./sheet-page.mjs";
import { HW, HH } from "../viewer/sheet-grid.js";
import { hooks } from "../viewer/sheet.js";

after(() => setTimeout(() => process.exit(), 50));
process.env.OPENRENDER_FSYNC ??= "0";
const X = () => hooks.X;
const at = () => { const { r, c } = X().G.sel; return String.fromCharCode(65 + c) + (r + 1); };
const go = (cell) => { $(".sx-name").value = cell; key($(".sx-name"), "Enter"); };
const sink = () => $(".sx-sink");
// a cell typed as a person does: its first key opens it, the rest go into the editor, then Tab or Enter
function typeIn(text, then) {
  key(sink(), text[0]);
  $(".sx-editor textarea").value = text;
  key($(".sx-editor textarea"), then);
}

test("a row typed with Tab whose last cells are left empty: Enter goes on to the next row where the row began, it doesn't open the empty cell", async () => {
  const p = await openSheet([]);
  try {
    go("A2");
    typeIn("Ana Lopez", "Tab");
    typeIn("45", "Tab");
    key(sink(), "Tab");                        // Notes: nothing for her
    assert.equal(at(), "D2");
    key(sink(), "Enter");
    assert.equal(at(), "A3");
    assert.ok(!X().G.editing, "nothing opened");
    typeIn("Ben Okafor", "Tab");
    assert.equal(X().G.model.sheets.s1.cells.A3.v, "Ben Okafor");
    assert.equal(X().G.model.sheets.s1.cells.D2, undefined);
    // a cell clicked on (no row under way): Enter opens it, as before
    go("B2");
    key(sink(), "Enter");
    assert.ok(X().G.editing);
    key($(".sx-editor textarea"), "Escape");
    await sleep(50);
  } finally { await p.stop(); }
});

test("a double-click on the fill handle fills down as far as the column beside it goes, and stops before what is in the way", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [[2], [3], [4], [5], [6]] }, { op: "cells.set", at: "B1", values: [["=A1*2"]] }, { op: "cells.set", at: "C5", values: [["kept"]] }, { op: "cells.set", at: "C1", values: [["=A1+1"]] }]);
  try {
    const sc = $(".sg-scroll"), mouse = (x, y, t) => ({ pointerType: "mouse", pointerId: 1, button: 0, buttons: 1, clientX: x, clientY: y, offsetX: x, offsetY: y, timeStamp: t, target: sc, preventDefault() {}, stopPropagation() {} });
    sc.scrollLeft = sc.scrollTop = 0;
    const twice = (x, y) => { for (const t of [1000, 1150]) { sc.dispatchEvent({ type: "pointerdown", ...mouse(x, y, t) }); fire("pointerup", mouse(x, y, t + 40)); } };
    go("B1");
    twice(HW + 2 * 92 - 1, HH + 23 - 1);
    await until(async () => (await p.cells()).B5 != null);
    const c = await p.cells();
    assert.deepEqual([c.B2, c.B5, c.B6], ["=A2*2", "=A5*2", undefined]);
    // C: the column left of it (B) goes to row 5 now, but C5 holds something: up to C4
    go("C1");
    twice(HW + 3 * 92 - 1, HH + 23 - 1);
    await until(async () => (await p.cells()).C4 != null);
    const d = await p.cells();
    assert.deepEqual([d.C2, d.C4, d.C5], ["=A2+1", "=A4+1", "kept"]);
    // one Undo takes the fill back
    X().undo();
    await until(async () => (await p.cells()).C2 == null);
  } finally { await p.stop(); }
});

test("money or a long date put on a column by hand widens it, in the same step, instead of drawing the numbers small", async () => {
  const p = await openSheet([{ op: "cells.set", at: "E1", values: [["Per night"], [123456789.5], [45]] }]);
  try {
    go("E1:E3");
    assert.equal(X().G.sheet().cols?.E?.w, undefined);
    click($('.sx-dock [data-a="dollar"]'));
    await until(() => X().G.sheet().cols?.E?.w > 92);
    assert.equal(X().G.model.sheets.s1.cells.E2.fmt, "$#,##0.00");
    X().undo();
    assert.equal(X().G.sheet().cols?.E?.w, undefined, "one Undo: the width and the format");
    assert.equal(X().G.model.sheets.s1.cells.E2.fmt, undefined);
  } finally { await p.stop(); }
});

test("an option of a dropdown typed in other letters is that option: yes is Yes, with its colour", async () => {
  const { applySheetOps, emptyBook, emptySheet } = await import("../viewer/sheet-ops.js");
  const m = { book: { ...emptyBook(), sheets: [{ id: "s1", name: "Sheet1" }] }, sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.format", range: "G2:G4", type: "dropdown", options: [{ label: "Yes" }, { label: "No" }] }, { op: "cells.set", at: "G2", values: [["yes"], [" NO "], ["maybe"]] }]);
  assert.deepEqual(["G2", "G3", "G4"].map((a) => m.sheets.s1.cells[a].v), ["Yes", "No", "maybe"]);
});

test("⌘Enter with a range picked puts what was typed in each of its cells, a formula moved for each, in one step", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A2", values: [[1], [2], [3]] }]);
  try {
    go("G2:G4");
    key(sink(), "n");
    $(".sx-editor textarea").value = "no";
    key($(".sx-editor textarea"), "Enter", { metaKey: true });
    await until(async () => (await p.cells()).G4 != null);
    go("H2:H4");
    key(sink(), "=");
    $(".sx-editor textarea").value = "=A2*10";
    key($(".sx-editor textarea"), "Enter", { metaKey: true });
    await until(async () => (await p.cells()).H4 != null);
    const c = await p.cells();
    assert.deepEqual([c.G2, c.G3, c.G4, c.H2, c.H3, c.H4], ["no", "no", "no", "=A2*10", "=A3*10", "=A4*10"]);
    assert.equal($(".sx-name").value, "H2:H4", "the range stays picked");
    X().undo();
    await until(async () => (await p.cells()).H3 == null);
    assert.equal((await p.cells()).G3, "no", "one Undo: the last fill only");
  } finally { await p.stop(); }
});

test("the filter button on a table's column sorts too, first thing in it, as in Sheets and Excel", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Name", "Cost"], ["Ana", 90], ["Ben", 120], ["Cleo", 25]] }, { op: "table.add", range: "A1:B4", id: "t1" }]);
  try {
    const t = X().G.sheet().tables[0];
    X().menus.filterColumn(t, 1);
    const sorts = [...document.querySelectorAll(".sx-fsort button")].map((b) => b.textContent.trim());
    assert.deepEqual(sorts, ["Sort Smallest first", "Sort Largest first"]);
    click(document.querySelector('.sx-fsort [data-sort="d"]'));
    assert.deepEqual(X().mine.seen(X().G.sheet().tables[0]).sort, [{ col: "B", desc: true }]);
    assert.ok(!document.querySelector(".sx-filter"), "the dialog closes");
    X().menus.filterColumn(X().G.sheet().tables[0], 0);
    assert.deepEqual([...document.querySelectorAll(".sx-fsort button")].map((b) => b.textContent.trim()), ["Sort A to Z", "Sort Z to A"], "words: A to Z");
    click(document.querySelector('.sx-filter [value="no"]'));
  } finally { await p.stop(); }
});

test("a new pivot starts from the column of words that groups (Room) and the amounts that matter (Cost), never a sum of dates", async () => {
  const { guessPivot } = await import("../viewer/sheet-pivot-panel.js");
  const head = ["Name", "Arrives", "Room", "Per night", "Cost", "Paid"];
  const rooms = ["Double", "Single", "Dorm"];
  const data = Array.from({ length: 12 }, (_, i) => [`P${i}`, 46458 + (i % 2), rooms[i % 3], 45, 90, i % 3 ? "Yes" : ""]);
  const grid = [head, ...data];
  const g = { r1: 0, c1: 0, r2: 12, c2: 5 };
  const value = (r, c) => grid[r][c], fmtOf = (r, c) => (c === 1 ? "dddd, mmmm d, yyyy" : c >= 3 && c <= 4 ? "$#,##0.00" : null), cell = (r, c) => (c === 4 && r ? { f: `=C${r + 1}*D${r + 1}` } : {});
  assert.deepEqual(guessPivot(g, value, fmtOf, cell), { rows: ["Room"], values: [{ field: "Cost", by: "sum" }] });
  // only dates for numbers: the rows are counted
  const g2 = { r1: 0, c1: 0, r2: 12, c2: 2 };
  assert.deepEqual(guessPivot(g2, value, fmtOf, cell), { rows: ["Room"], values: [{ field: "Room", by: "counta" }] });
});

test("typed as people type them: 0612345678 keeps its 0, 10% is ten percent, 3-5 and 1/2 stay as written, =1+1 is 2", async () => {
  const { parseInput } = await import("../viewer/sheet-format.js");
  assert.deepEqual(parseInput("0612345678"), { v: "0612345678", text: true });
  assert.deepEqual(parseInput("01234"), { v: "01234", text: true });
  assert.deepEqual(parseInput("0"), { v: 0 });
  assert.deepEqual(parseInput("0.5"), { v: 0.5 });
  assert.deepEqual(parseInput("10%"), { v: 0.1, fmt: "0%" });
  assert.equal(parseInput("3-5").v, "3-5");
  assert.equal(parseInput("1/2").v, "1/2");
  assert.deepEqual(parseInput("=1+1"), { f: "=1+1" });
});

test("⌘; puts today's date in the cell, or where you type in it", async () => {
  const { todayIn } = await import("../viewer/sheet-format.js");
  const p = await openSheet([]);
  try {
    go("F1");
    key(sink(), ";", { metaKey: true });
    assert.ok(X().G.editing, "it opens with the date in it");
    key($(".sx-editor textarea"), "Enter");
    const c = X().G.model.sheets.s1.cells.F1;
    assert.equal(c.v, todayIn(X().G.model.book.timeZone));
    assert.match(c.fmt, /yyyy/);
    go("G1");
    key(sink(), "a");
    const ta = $(".sx-editor textarea");
    ta.value = "paid "; ta.selectionStart = ta.selectionEnd = 5;
    key(ta, ";", { metaKey: true });
    assert.match(ta.value, /^paid \d{1,2}\/\d{1,2}\/\d{4}$/);
    key(ta, "Escape");
    await sleep(50);
  } finally { await p.stop(); }
});

test("a cell dragged by its edge moves there, and a formula that reads it follows it", async () => {
  const p = await openSheet([{ op: "cells.set", at: "E2", values: [[3]] }, { op: "cells.set", at: "A1", values: [["=E2*2"]] }]);
  try {
    const sc = $(".sg-scroll"), mouse = (x, y, t) => ({ pointerType: "mouse", pointerId: 1, button: 0, buttons: 1, clientX: x, clientY: y, offsetX: x, offsetY: y, timeStamp: t, target: sc, preventDefault() {}, stopPropagation() {} });
    sc.scrollLeft = sc.scrollTop = 0;
    go("E2");
    const x = HW + 4 * 92 + 1, mid = HH + 23 + 10;          // E2's left edge
    sc.dispatchEvent({ type: "pointerdown", ...mouse(x, mid, 1000) });
    sc.dispatchEvent({ type: "pointermove", ...mouse(x, HH + 4 * 23 + 10, 1050) });
    fire("pointerup", mouse(x, HH + 4 * 23 + 10, 1100));
    await until(async () => (await p.cells()).E5 === 3);
    const c = await p.cells();
    assert.equal(c.E2, undefined);
    assert.equal(c.A1, "=E5*2");
    assert.equal($(".sx-name").value, "E5");
  } finally { await p.stop(); }
});

test("a row that grew for two lines typed in it goes back down when they are one again; a row sized by hand stays", async () => {
  const p = await openSheet([{ op: "rows.resize", at: 5, size: 60 }]);
  try {
    const typeAt = (cell, text) => { go(cell); key(sink(), text[0]); $(".sx-editor textarea").value = text; key($(".sx-editor textarea"), "Enter"); };
    typeAt("E1", "line one\nline two");
    const tall = X().G.sheet().rows?.["1"];
    assert.ok(tall?.h > 23 && tall.fit, JSON.stringify(tall));
    typeAt("E1", "one line");
    assert.equal(X().G.sheet().rows?.["1"], undefined, "back to the default height");
    typeAt("E5", "short");
    assert.equal(X().G.sheet().rows["5"].h, 60, "sized by hand: stays");
    await until(async () => { const r = await (await fetch(p.url + p.at)).json().catch(() => null); return true; }).catch(() => {});
  } finally { await p.stop(); }
});

test("a click on the edge of the selected cell picks the cell under the pointer, and a right-click there opens the cell's menu", async () => {
  const p = await openSheet([{ op: "cells.set", at: "E2", values: [[3]] }]);
  try {
    const sc = $(".sg-scroll"), mouse = (x, y, t) => ({ pointerType: "mouse", pointerId: 1, button: 0, buttons: 1, clientX: x, clientY: y, offsetX: x, offsetY: y, timeStamp: t, target: sc, preventDefault() {}, stopPropagation() {} });
    sc.scrollLeft = sc.scrollTop = 0;
    go("E2");
    const x = HW + 5 * 92 + 2, mid = HH + 23 + 10;          // just inside F2, on E2's right edge
    sc.dispatchEvent({ type: "pointerdown", ...mouse(x, mid, 1000) });
    fire("pointerup", mouse(x, mid, 1050));
    assert.equal($(".sx-name").value, "F2");
    go("E2");
    click(sc, "contextmenu", { clientX: HW + 4 * 92 + 1, clientY: mid });
    assert.ok(document.querySelector(".menu"), "the menu opens");
  } finally { await p.stop(); }
});

test("a picture or a Word file dropped on a sheet becomes a render of its own, the sheet stays open, and one line says where it went", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["kept"]] }]);
  try {
    const before = globalThis.location.href;
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    const file = new File([png], "photo.png", { type: "image/png" });
    for (const fn of document._listeners.get("drop") || []) fn({ dataTransfer: { types: ["Files"], files: [file], items: [] }, preventDefault() {}, stopPropagation() {} });
    await until(() => [...document.querySelectorAll(".toast")].some((t) => /photo\.png is a design of its own now/.test(t.textContent)));
    assert.equal(globalThis.location.href, before, "still on the sheet");
    const t = [...document.querySelectorAll(".toast")].find((x) => /photo\.png/.test(x.textContent));
    assert.ok(t.querySelector("button"), "a way there: Open");
    // a PDF can't come in at all: one line says why, and the sheet stays as it was
    const pdf = new File(["%PDF-1.4\n"], "invoice.pdf", { type: "application/pdf" });
    for (const fn of document._listeners.get("drop") || []) fn({ dataTransfer: { types: ["Files"], files: [pdf], items: [] }, preventDefault() {}, stopPropagation() {} });
    await until(() => [...document.querySelectorAll(".toast")].some((t) => /^invoice\.pdf isn't brought in: a PDF can't be read yet/.test(t.textContent)));
    assert.equal(globalThis.location.href, before);
    assert.equal(X().G.model.sheets.s1.cells.A1.v, "kept");
  } finally { await p.stop(); }
});

test("Sort from the cell menu with another tab reading one row: all of it sorts, that formula follows its row and shows the same, one Undo takes back both (0w11a3)", async () => {
  const p = await openSheet([
    { op: "cells.set", at: "A1", values: [["Name", "Amount"], ["Cleo", 3], ["Ana", 1], ["Ben", 2], ["Dee", 4]] },
    { op: "sheet.add", name: "Other", id: "s2" }, { op: "cells.set", sheet: "s2", at: "A1", values: [["=Sheet1!A4", "=SUM(Sheet1!B2:B5)"]] },
  ]);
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
  const names = () => ["A2", "A3", "A4", "A5"].map((a) => X().G.model.sheets.s1.cells[a].v);
  try {
    await sortB();
    assert.deepEqual(names(), ["Ana", "Ben", "Cleo", "Dee"], "every row sorted");
    assert.equal(X().G.model.sheets.s2.cells.A1.f, "=Sheet1!A3", "Ben's cell, where it went");
    assert.equal(X().G.engine.value("s2", 0, 0), "Ben", "it shows the same");
    assert.equal(X().G.model.sheets.s2.cells.B1.f, "=SUM(Sheet1!B2:B5)", "a range over all of it stays as it is");
    const t = [...document.querySelectorAll(".toast")].find((x) => /^Sorted\. Other!A1 follows its row and shows the same/.test(x.textContent));
    assert.ok(t && [...t.querySelectorAll("button")].some((b) => b.textContent === "Undo"));
    await until(async () => (await p.cells("s2")).A1 === "=Sheet1!A3" && (await p.cells()).A3 === "Ben");
    X().undo();
    assert.deepEqual(names(), ["Cleo", "Ana", "Ben", "Dee"]);
    assert.equal(X().G.model.sheets.s2.cells.A1.f, "=Sheet1!A4");
    await until(async () => (await p.cells("s2")).A1 === "=Sheet1!A4" && (await p.cells()).A4 === "Ben");
    // a formula elsewhere over part of the rows as a range: nothing sorts, the line names it, Sort anyway sorts
    X().apply([{ op: "cells.set", sheet: "s2", at: "C1", values: [["=SUM(Sheet1!B2:B3)"]] }]);
    document.querySelectorAll(".toast").forEach((x) => x.remove());
    await sortB();
    assert.deepEqual(names(), ["Cleo", "Ana", "Ben", "Dee"], "not sorted");
    const no = [...document.querySelectorAll(".toast")].find((x) => /^Not sorted: Other!C1 reads Sheet1!B2:B3, part of these rows, and would read other rows after it/.test(x.textContent));
    assert.ok(no, [...document.querySelectorAll(".toast")].map((x) => x.textContent).join(" | "));
    press([...no.querySelectorAll("button")].find((b) => b.textContent === "Sort anyway"));
    await sleep(50);
    assert.deepEqual(names(), ["Ana", "Ben", "Cleo", "Dee"]);
    assert.equal(X().G.model.sheets.s2.cells.A1.f, "=Sheet1!A3");
  } finally { await p.stop(); }
});
test("another tab deletes the tab somebody is typing in: the cell closes at once, the words are said, nothing lands anywhere later (0w11a2)", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["one"]] }, { op: "sheet.add", name: "Two", id: "s2" }, { op: "cells.set", sheet: "s2", at: "A1", values: [["two"]] }]);
  try {
    X().switchSheet("s2");
    go("B3");
    key(sink(), "h");
    $(".sx-editor textarea").value = "hello there";
    assert.ok(X().G.editing);
    const e = await p.agent([{ op: "sheet.delete", sheet: "s2" }]);
    e.hear();
    await until(() => !X().G.editing);
    assert.equal(X().G.sid, "s1", "on a tab that is there");
    assert.ok($(".sx-editor").hidden);
    assert.ok([...document.querySelectorAll(".toast")].some((t) => t.textContent === "Not saved: that tab was deleted meanwhile. You had typed: hello there"));
    assert.equal(X().G.model.sheets.s2, undefined);
    key(sink(), "Enter");
    key($(".sx-editor textarea"), "Escape");
    assert.deepEqual(Object.keys(X().G.model.sheets.s1.cells), ["A1"], "nothing typed into Sheet1");
  } finally { await p.stop(); }
});

test("renaming a tab another tab deleted that same moment: one line in words, not the server's list of tab ids (0w11a4)", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["one"]] }, { op: "sheet.add", name: "Two", id: "s2" }]);
  try {
    await X().settled();
    await p.agent([{ op: "sheet.delete", sheet: "s2" }]);          // not heard here yet
    X().apply([{ op: "sheet.rename", sheet: "s2", name: "Costs" }]);
    await until(() => [...document.querySelectorAll(".toast")].some((t) => /^Not saved \(/.test(t.textContent)));
    const said = [...document.querySelectorAll(".toast")].map((t) => t.textContent).find((t) => /^Not saved \(/.test(t));
    assert.match(said, /^Not saved \([^)]*\): that tab was deleted meanwhile$/);
  } finally { await p.stop(); }
});

test("Conditional formatting: Is equal to… colours the cells that say No, in any case, and only those", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Paid"], ["Yes"], ["No"], ["no"], ["Nope"]] }]);
  try {
    X().setSel(1, 0); X().setSel(4, 0, { extend: true });
    click(X().grid.scroller, "contextmenu", { clientX: HW + 40, clientY: HH + 2 * 23 + 10 });      // on A3, in the selection
    await sleep(10);
    const item = (w) => [...document.querySelectorAll(".menu button")].find((b) => (b.querySelector(".label") || b).textContent.trim() === w);
    const press = (el) => el.dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {} });
    press(item("Conditional formatting")); await sleep(10);
    press(item("Is equal to…")); await sleep(10);
    const d = document.querySelector("dialog.sx-cf");
    d.querySelector(".v1").value = "No";
    press(d.querySelector('[value="yes"]'));
    await sleep(10);
    const [f] = X().G.sheet().cf;
    assert.deepEqual([f.range, f.rule.kind, f.rule.value], ["A2:A5", "eq", "No"]);
    const { ruleHolds } = await import("../viewer/sheet-ops.js");
    assert.deepEqual(["Yes", "No", "no", "Nope"].map((v, i) => ruleHolds(f.rule, v, i + 1, 0, { evalAt: () => null, text: v })), [false, true, true, false]);
  } finally { await p.stop(); }
});

test("the title's ··· menu has Print with ⌘P under Export, where a spreadsheet's File menu has it", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["x"]] }]);
  try {
    p.page.moreMenu(document.body, {});
    await sleep(10);
    const words = [...document.querySelectorAll(".menu button")].map((b) => (b.querySelector(".label") || b).textContent.trim());
    const i = words.indexOf("Export");
    assert.ok(i >= 0);
    assert.equal(words[i + 1], "Print (Sheet1)");
    assert.match([...document.querySelectorAll(".menu button")][i + 1].textContent, /P/);
  } finally { await p.stop(); }
});

test("the menu says Not set for a sheet without a time zone, and has the sheet's own among the ones to choose", async () => {
  const { zoneChoices } = await import("../viewer/sheet-menus.js");
  const none = zoneChoices(null, "Europe/Amsterdam"), kolkata = zoneChoices("Asia/Kolkata", "America/New_York");
  assert.deepEqual([none.set, none.said], [null, "Not set"]);
  assert.deepEqual([kolkata.set, kolkata.said, kolkata.list.filter((z) => z === "Asia/Kolkata").length], ["Asia/Kolkata", "Asia/Kolkata", 1]);
  assert.ok(zoneChoices(null, "Africa/Lagos").list.includes("Africa/Lagos"));
  const p = await openSheet([{ op: "book.update", timeZone: null }]);
  try {
    const said = () => { $('[data-a="numfmt"]').dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {} }); return [...document.querySelectorAll(".sx-numfmt button")].map((b) => b.textContent).find((t) => /Time zone/.test(t)); };
    assert.match(said(), /Not set/);
    X().apply([{ op: "book.update", timeZone: "Asia/Kolkata" }]);
    assert.match(said(), /Asia\/Kolkata/);
  } finally { await p.stop(); }
});

test("a new dropdown under a header like Paid starts as Yes / No; under Priority as High, Medium, Low; else Status as before", async () => {
  const { presetFor } = await import("../viewer/sheet-menus.js");
  assert.deepEqual(["Paid", "paid?", "Coming", "Confirmed", "Priority", "Room", ""].map((h) => presetFor(h).map((o) => o.label).join("/")),
    ["Yes/No", "Yes/No", "Yes/No", "Yes/No", "High/Medium/Low", "Not started/In progress/Done/Blocked", "Not started/In progress/Done/Blocked"]);
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Name", "Paid"], ["Ana", null], ["Ben", null]] }]);
  try {
    go("B2");
    await sleep(20);
    $('[data-a="dropdown"]').dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {} });
    await sleep(10);
    const d = document.querySelector("dialog[open], dialog");
    assert.ok(d, "the options dialog");
    assert.deepEqual([...d.querySelectorAll("input")].map((i) => i.value).filter(Boolean), ["Yes", "No"]);
  } finally { await p.stop(); }
});

test("lines with commas pasted into one column: one line offers to split them, and its button splits them into columns", async () => {
  const p = await openSheet([]);
  try {
    document.activeElement = sink();
    X().setSel(0, 0);
    const board = { "text/plain": "Ana Lopez,45,Oak\nBen Okafor,30,Pine\nCleo Berg,55,Birch\n" };
    document._listeners.get("paste").forEach((fn) => fn({ preventDefault() {}, clipboardData: { getData: (t) => board[t] || "" } }));
    await until(() => [...document.querySelectorAll(".toast")].some((t) => /^Pasted in one column\. Split it at the commas\?/.test(t.textContent)));
    assert.equal(X().G.model.sheets.s1.cells.A1.v, "Ana Lopez,45,Oak");
    const t = [...document.querySelectorAll(".toast")].find((x) => /^Pasted in one column/.test(x.textContent));
    t.querySelector("button").dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {} });
    await until(() => X().G.model.sheets.s1.cells.B1);
    const c = X().G.model.sheets.s1.cells;
    assert.deepEqual([c.A1.v, c.B1.v, c.C1.v, c.A3.v, c.B3.v, c.C3.v], ["Ana Lopez", 45, "Oak", "Cleo Berg", 55, "Birch"]);
    // a list of names alone: nothing offered
    document.querySelectorAll(".toast").forEach((x) => x.remove());
    X().setSel(0, 5);
    board["text/plain"] = "Ana\nBen\nCleo";
    document._listeners.get("paste").forEach((fn) => fn({ preventDefault() {}, clipboardData: { getData: (t) => board[t] || "" } }));
    await until(() => X().G.model.sheets.s1.cells.F3);
    await sleep(20);
    assert.ok(![...document.querySelectorAll(".toast")].some((x) => /^Pasted in one column/.test(x.textContent)));
  } finally { await p.stop(); }
});

test("dates picked: the bar counts them instead of a sum like 1,393,749, and Min and Max are dates", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Arrives"], [46458], [46459], [46458]] }, { op: "cells.format", range: "A2:A4", fmt: "yyyy-mm-dd" }, { op: "cells.set", at: "B1", values: [["Cost"], [90], [45], [55]] }]);
  try {
    const bar = (r1, c1, r2, c2) => { X().setSel(r1, c1, { range: { r1, c1, r2, c2 } }); X().updateBars(); return $(".sx-sum").textContent; };
    assert.equal(bar(1, 0, 3, 0), "Count 3");
    assert.equal(bar(1, 1, 3, 1), "Sum 190", "numbers as before");
    bar(1, 0, 3, 0);
    $(".sx-sum").dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {} });
    await sleep(10);
    const hints = Object.fromEntries([...document.querySelectorAll(".menu button")].map((b) => [(b.querySelector(".label") || b).textContent.trim(), b.querySelector(".hint")?.textContent.trim()]));
    assert.equal(hints.Sum, "–");
    assert.equal(hints.Min, "2027-03-12");
    assert.equal(hints.Max, "2027-03-13");
  } finally { await p.stop(); }
});

test("an empty dropdown cell: one click on its arrow opens its list; a click elsewhere in it only selects it", async () => {
  const p = await openSheet([{ op: "cells.set", at: "B1", values: [["Paid"]] }, { op: "cells.format", range: "B2:B3", type: "dropdown", options: [{ label: "Yes" }, { label: "No" }] }]);
  try {
    const sc = $(".sg-scroll"), mouse = (x, y, t) => ({ pointerType: "mouse", pointerId: 1, button: 0, buttons: 1, clientX: x, clientY: y, offsetX: x, offsetY: y, timeStamp: t, target: sc, preventDefault() {}, stopPropagation() {} });
    sc.scrollLeft = sc.scrollTop = 0;
    const listed = () => [...document.querySelectorAll(".menu button")].map((b) => (b.querySelector(".label") || b).textContent.trim()).filter((w) => w === "Yes" || w === "No");
    const mid = HH + 23 + 10;
    sc.dispatchEvent({ type: "pointerdown", ...mouse(HW + 92 + 30, mid, 5000) });          // B2, on its words' side
    fire("pointerup", mouse(HW + 92 + 30, mid, 5050));
    await sleep(20);
    assert.equal(at(), "B2");
    assert.deepEqual(listed(), [], "selected, no list yet");
    sc.dispatchEvent({ type: "pointerdown", ...mouse(HW + 2 * 92 - 10, HH + 2 * 23 + 10, 7000) });   // B3's arrow
    fire("pointerup", mouse(HW + 2 * 92 - 10, HH + 2 * 23 + 10, 7050));
    await sleep(20);
    assert.equal(at(), "B3");
    assert.deepEqual(listed(), ["Yes", "No"]);
  } finally { await p.stop(); }
});

test("the dropdown options dialog opens at a set height with room for four options, so a preset doesn't move Done from under the pointer", async () => {
  const css = (await import("node:fs")).readFileSync(new URL("../viewer/sheet.css", import.meta.url), "utf8");
  assert.match(css, /dialog\.sx-options\[open\]\s*\{[^}]*margin-top:\s*14vh/);
  assert.match(css, /\.sx-options \.sx-opts\s*\{[^}]*min-height:\s*138px/);
});

test("headers typed make a table that shows nothing (no button, no filter marks) until it is filtered or sorted; one made on purpose shows as before", async () => {
  const { quietTable } = await import("../viewer/sheet-ops.js");
  assert.equal(quietTable({ auto: true }, {}), true);
  assert.equal(quietTable({ auto: true, filters: { 0: { values: ["x"] } } }, {}), false);
  assert.equal(quietTable({ id: "t", auto: true }, { mine: { tables: { t: { sort: [{ col: "A" }] } } } }), false);
  assert.equal(quietTable({ own: true }, {}), false);
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Name", "Paid"], ["Ana", "Yes"], ["Ben", "No"]] }, { op: "table.add", range: "A1:B3", auto: true, id: "ta" }, { op: "cells.set", at: "E1", values: [["Room", "Cost"], ["Oak", 45]] }, { op: "table.add", range: "E1:F2", own: true, id: "tb" }]);
  try {
    X().grid.layout?.(); X().updateBars?.();
    await sleep(30);
    const btn = (id) => document.querySelector(`.sx-tbtn[data-t="${id}"]`);
    assert.equal(btn("ta").hidden, true, "no button on a typed table");
    assert.equal(btn("tb").hidden, false, "a table made on purpose has its button");
    // a click on the right end of a typed header opens no filter
    X().side.cellClicked(0, 1, { vx: HW + 2 * 92 - 5 });
    assert.ok(!document.querySelector("dialog[open]"), "nothing opened");
    // filtered from the menu: it shows
    X().apply([{ op: "filter.set", table: "ta", col: "B", values: ["Yes"] }]);
    X().grid.layout?.(); X().updateBars?.();
    await sleep(30);
    assert.equal(btn("ta").hidden, false);
  } finally { await p.stop(); }
});

test("a cell gone to near the bottom is scrolled up clear of the format toolbar that floats over the grid", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: Array.from({ length: 30 }, (_, i) => [`row ${i + 1}`]) }]);
  const dock = $(".sx-dock"), grid = $(".sx-grid"), sc = $(".sg-scroll");
  grid.getBoundingClientRect = () => ({ left: 0, top: 0, right: 600, bottom: 200, width: 600, height: 200, x: 0, y: 0 });
  dock.getBoundingClientRect = () => ({ left: 100, top: 150, right: 500, bottom: 194, width: 400, height: 44, x: 100, y: 150 });
  sc.scrollTop = 0;
  go("A6"); await sleep(20);
  assert.equal(at(), "A6");
  // A6 ends at 6 rows down; with the toolbar's 50 px off the view it has to come up from under it
  assert.ok(sc.scrollTop > 0, `scrollTop ${sc.scrollTop}`);
  const bottom = HH + 6 * 23 - sc.scrollTop;
  assert.ok(bottom <= 150, `A6 ends at ${bottom}, under the toolbar at 150`);
  await p.stop();
});

test("Conditional formatting: Custom formula… with =$B2=\"No\" over A2:C4 colours the whole row of each guest who hasn't paid", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Name", "Paid", "Notes"], ["Ana", "Yes", ""], ["Ben", "No", "late"], ["Cleo", "no", ""]] }]);
  try {
    X().setSel(1, 0); X().setSel(3, 2, { extend: true });
    click(X().grid.scroller, "contextmenu", { clientX: HW + 40, clientY: HH + 23 + 10 });
    await sleep(10);
    const item = (w) => [...document.querySelectorAll(".menu button")].find((b) => (b.querySelector(".label") || b).textContent.trim() === w);
    const press = (el) => el.dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {} });
    press(item("Conditional formatting")); await sleep(10);
    press(item("Custom formula…")); await sleep(10);
    const d = document.querySelector("dialog.sx-cf");
    assert.match(d.textContent, /Write it for A2: =\$C2="No" colours each row whose C says No/);
    d.querySelector(".v1").value = '$B2="No"';
    press(d.querySelector('[value="yes"]'));
    await sleep(10);
    const [f] = X().G.sheet().cf;
    assert.deepEqual([f.range, f.rule.kind, f.rule.value, f.rule.at], ["A2:C4", "formula", '=$B2="No"', "A2"]);
    const { ruleHolds } = await import("../viewer/sheet-ops.js");
    const holds = (r, c) => ruleHolds(f.rule, null, r, c, { evalAt: (t, rr, cc) => X().G.engine.evalText(t, X().G.sid, rr, cc), text: () => "" });
    assert.deepEqual([[1, 0], [1, 2], [2, 0], [2, 2], [3, 1]].map(([r, c]) => holds(r, c)), [false, false, true, true, true]);
  } finally { await p.stop(); }
});

test("7 typed where the cells are percentages is 7%, in a cell of its own format or right under three; an agent's 7 stays 7", async () => {
  const p = await openSheet([{ op: "cells.set", at: "E1", values: [["12%"], ["5.5%"], ["3%"]] }, { op: "cells.format", range: "E1:E3", fmt: "0.0%" }]);
  try {
    const c = () => X().G.model.sheets.s1.cells, typeAt = (cell, text) => { go(cell); key(sink(), text[0]); $(".sx-editor textarea").value = text; key($(".sx-editor textarea"), "Enter"); };
    typeAt("E4", "7");
    assert.deepEqual([c().E4.v, c().E4.fmt], [0.07, "0.0%"], "under them");
    typeAt("E2", "-12.5");
    assert.deepEqual([c().E2.v, c().E2.fmt], [-0.125, "0.0%"], "over one");
    typeAt("E5", "0.08");
    assert.equal(c().E5.v, 0.08, "less than one is as it stands");
    typeAt("E6", "12%");
    assert.equal(c().E6.v, 0.12);
    typeAt("F1", "7");
    assert.deepEqual([c().F1.v, c().F1.fmt], [7, undefined], "a cell that isn't one");
    await until(async () => (await p.cells()).E4 === 0.07);
  } finally { await p.stop(); }
  const { applySheetOps, emptyBook, emptySheet } = await import("../viewer/sheet-ops.js");
  const m = { book: emptyBook("P"), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["12%"], ["5%"], ["3%"]] }, { op: "cells.set", at: "A2", values: [[7]] }]);
  assert.equal(m.sheets.s1.cells.A2.v, 7);
});
