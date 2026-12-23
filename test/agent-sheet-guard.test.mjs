// Cells the person protected: an agent is told which they are, and what would change one or take the protection off is
// refused before anything is written, unless the user asked for it (over: true). And a sort that keeps its header, values
// copied without their formulas, protection taken off a part, and a short answer to a long write.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { guardOps } from "../lib/sheet-guard.mjs";
import { rangesWithout } from "../viewer/sheet-op-parts.js";
import { parseRange, rangeText } from "../viewer/sheet-formula.js";

let S, T, client;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  client = {
    async call(method, p, body) {
      const res = await fetch(S.url + p, { method, headers: { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) }), j = await res.json().catch(() => null);
      if (!res.ok) throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j });
      return j;
    },
  };
  T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
});
after(async () => { await S.stop(); });

const ok = async (name, args) => { const s = await T.call(name, args); try { return JSON.parse(s); } catch { return s; } };
const files = async (id) => { const { book, sheets } = await client.call("GET", `/api/artifacts/${id}/sheet`); return { book, sheets }; };
const person = (id, ...ops) => client.call("POST", `/api/artifacts/${id}/sheet/ops`, { ops });
const STOCK = [["Item", "Qty", "Price", "Total"], ["Tea", 3, 2.5, "=B2*C2"], ["Coffee", 1, 4, "=B3*C3"], ["Jam", 9, 1, "=B4*C4"]];
async function sheet(...more) {
  const { id } = await ok("create_artifact", { type: "sheet", title: "Stock" });
  await person(id, { op: "cells.set", at: "A1", values: STOCK }, ...more);
  return id;
}
// Refused, with these words in it, and nothing written.
async function refused(id, name, args, ...res) {
  const was = await files(id);
  await assert.rejects(T.call(name, { id, ...args }), (e) => { assert.ok(e instanceof ToolError, e.stack); assert.equal(e.status, 403); for (const re of res) assert.match(e.message, re); assert.match(e.message, /over: true/); return true; });
  assert.deepEqual(await files(id), was);
}

test("get_sheet says what is protected, here and on other tabs", async () => {
  const id = await sheet({ op: "protect.range", range: "A2:B3" }, { op: "cells.format", range: "D4", protected: true }, { op: "sheet.add", name: "Rates" }, { op: "sheet.protect", sheet: "Rates" });
  assert.match(await ok("get_sheet", { id }), /\nProtected \(change these only when the user asks\): A2:B3, D4, and cells on “Rates”/);
  assert.match(await ok("get_sheet", { id, sheet: "Rates" }), /\nProtected [^:]*: this whole tab, and cells on “Sheet1”/);
  assert.doesNotMatch(await ok("get_sheet", { id: await sheet() }), /Protected/);
});

test("what would change a protected cell is refused, and the cells named; the rest goes on as ever", async () => {
  const id = await sheet({ op: "protect.range", range: "A2:B3" });
  await refused(id, "set_cells", { at: "A1", values: [["Thing", "Qty"], ["Tea", 3], ["Cocoa", 2]] }, /nothing was written: this changes protected cells: “Sheet1” A3:B3\./);
  await refused(id, "format_cells", { range: "A1:A4", bold: true }, /“Sheet1” A2:A3/);
  const edit = (...ops) => ({ ops });
  await refused(id, "edit_sheet", edit({ op: "cells.clear", range: "B:B" }), /B2:B3/);
  await refused(id, "edit_sheet", edit({ op: "cells.fill", from: "A1", to: "A1:A4" }), /A2:A3/);
  await refused(id, "edit_sheet", edit({ op: "cells.copy", from: "C1:D2", to: "B1" }), /B2/);
  await refused(id, "edit_sheet", edit({ op: "cells.copy", from: "A2", to: "F2", cut: true }), /A2/);
  await refused(id, "edit_sheet", edit({ op: "rows.delete", at: 3 }), /A3:B3/);
  await refused(id, "edit_sheet", edit({ op: "cols.delete", at: "A", count: 2 }), /A2:B3/);
  await refused(id, "edit_sheet", edit({ op: "sort", range: "A1:D4", by: [{ col: "B" }] }), /A2:B3/);
  await refused(id, "edit_sheet", edit({ op: "sheet.add", name: "Two" }, { op: "sheet.delete", sheet: "Sheet1" }), /the whole tab “Sheet1”/);
  // the good part of a batch isn't written either, and rows put in first are counted
  await refused(id, "edit_sheet", edit({ op: "rows.insert", at: 1 }, { op: "cells.set", at: "F1", values: [["x"]] }, { op: "cells.set", at: "A4", values: [["x"]] }), /“Sheet1” A4\./);
  // the same value again changes nothing; formulas that read a protected cell, and follow what moves, are no change to it
  await ok("set_cells", { id, at: "A1", values: [["Thing", "Qty"], ["Tea", 3]] });
  await ok("edit_sheet", { id, ops: [{ op: "rows.insert", at: 1 }, { op: "cells.set", at: "A2", values: [["Item"]] }, { op: "sheet.rename", sheet: "Sheet1", name: "Stock" }] });
  assert.deepEqual((await files(id)).sheets.s1.protectedRanges, ["A3:B4"]);
});

test("protection itself comes off only when the user asked, and then over: true does it all", async () => {
  const id = await sheet({ op: "protect.range", range: "A2:B3" }), off = { op: "protect.range", range: "A2", on: false };
  await refused(id, "edit_sheet", { ops: [off] }, /this takes the protection off “Sheet1” A2/);
  await refused(id, "edit_sheet", { ops: [off, { op: "cells.set", at: "A2", values: [["Green tea"]] }] }, /takes the protection off/);
  await ok("edit_sheet", { id, over: true, ops: [off, { op: "cells.set", at: "B3", values: [[5]] }] });
  assert.deepEqual((await files(id)).sheets.s1.protectedRanges, ["B2", "A3:B3"]);
  await ok("set_cells", { id, at: "A3", values: [["Espresso"]], over: true });
  await ok("format_cells", { id, range: "A3", bold: true, over: true });
  assert.deepEqual((await files(id)).sheets.s1.cells.A3, { v: "Espresso", s: { b: true } });
  // on a whole tab
  await person(id, { op: "sheet.protect" });
  await refused(id, "set_cells", { at: "Z9", values: [[1]] }, /Z9/);
  await refused(id, "edit_sheet", { ops: [{ op: "sheet.protect", on: false }] }, /takes the protection off the whole tab “Sheet1”/);
});

test("protected cells and rows that moved since the read hold together: over goes past the first only, and a base past neither", async () => {
  const id = await sheet({ op: "protect.range", range: "A2:B3" }), baseOf = (s) => /^base: (\S+)$/m.exec(s)[1];
  const base = baseOf(await ok("get_sheet", { id }));
  await refused(id, "set_cells", { at: "A2", values: [["x"]], base }, /A2/);
  await person(id, { op: "rows.insert", at: 1 });
  const was = await files(id);
  const late = (name, args) => assert.rejects(T.call(name, { id, ...args }), (e) => e.status === 409 && /^Nothing was written: rows or columns/.test(e.message));
  for (const how of [{ over: true }, { over: true, base }]) {
    await late("set_cells", { at: "A3", values: [["x"]], ...how });
    await late("format_cells", { range: "A3", bold: true, ...how });
    await late("edit_sheet", { ops: [{ op: "sheet.add", name: "New" }, { op: "cells.clear", range: "A3" }], ...how });      // the last of a batch counts too
  }
  assert.deepEqual(await files(id), was);
  const now = baseOf(await ok("get_sheet", { id }));
  await refused(id, "set_cells", { at: "A3", values: [["x"]], base: now }, /A3/);
  await ok("set_cells", { id, at: "A3", values: [["x"]], base: now, over: true });
});

test("an agent may protect cells, work on others after, and undo and restore go on", async () => {
  const id = await sheet();
  await ok("edit_sheet", { id, ops: [{ op: "protect.range", range: "A1:D1" }, { op: "cells.format", range: "A1:D1", style: { b: true } }] });
  await refused(id, "set_cells", { at: "A1", values: [["x"]] }, /A1/);
  await ok("undo_change", { id });
  assert.deepEqual((await files(id)).sheets.s1.protectedRanges, []);
  // an agent's change to cells that the person protects after it: still taken back
  await ok("set_cells", { id, at: "A2", values: [["Oolong"]] });
  await person(id, { op: "protect.range", range: "A2:A4" });
  await ok("undo_change", { id });
  assert.equal((await files(id)).sheets.s1.cells.A2.v, "Tea");
  // a person's own ops are never asked about here: their page asks
  await person(id, { op: "cells.set", at: "A2", values: [["Mate"]] });
  const v = await client.call("GET", `/api/artifacts/${id}/sheet/versions`);
  await ok("restore_version", { id, version: v.at(-1).id });
});

test("the guard leaves the model as it was, also when an op is wrong", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: STOCK }, { op: "protect.range", range: "A1" }]);
  const was = JSON.stringify(m);
  guardOps(m, [{ op: "cells.set", at: "B1", values: [[1]] }, { op: "nope" }, { op: "cells.set", at: "A1", values: [[1]] }]);
  assert.throws(() => guardOps(m, [{ op: "sort", range: "A1:D4", by: [{ col: "D", desc: true }], header: false }]), /A1/);
  assert.equal(JSON.stringify(m), was);
});

test("a sort without header keeps a first row that names numbers on top, and says what it did", async () => {
  const id = await sheet(), sort = (range, more = {}) => ok("edit_sheet", { id, ops: [{ op: "sort", range, by: [{ col: range[0] }], ...more }] });
  const column = async (a) => (await client.call("GET", `/api/artifacts/${id}/sheet/values?range=${a}`)).rows.map((r) => r[0]);
  // (a column of numbers of its own: Total's formulas, sorted alone, would read other rows and that is refused)
  await person(id, { op: "cells.set", at: "H1", values: [["Count"], [3], [1], [2]] });
  assert.deepEqual((await sort("H1:H4")).made, ["sort: row 1 stayed on top, as the header (header: false sorts it too)"]);
  assert.equal((await column("H1:H4"))[0], "Count");
  await person(id, { op: "cells.set", at: "F1", values: [["Day", "Runner"], ["2026-03-02", "Zoe"], ["2026-01-09", "Abe"]] });
  await sort("F1:G3");
  assert.deepEqual(await column("F1:F3"), ["Day", "2026-01-09", "2026-03-02"]);
  assert.deepEqual((await sort("G1:G3")).made, ["sort: row 1 was sorted along (header: true keeps it on top)"]);
  assert.deepEqual(await column("G1:G3"), ["Abe", "Runner", "Zoe"]);
  // as told, when told; and a row of data on top is no header
  assert.equal((await sort("F1:F3", { header: false })).made, undefined);
  assert.deepEqual(await column("F1:F3"), ["2026-01-09", "2026-03-02", "Day"]);
  // Qty and Price on their own: Total, which reads them row by row, would show other numbers, so it is refused, as the page refuses it
  await assert.rejects(sort("B2:C4"), /Not sorted: it would change/);
  // the page's sorts go as they went
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Qty"], [3], [1]] }, { op: "sort", range: "A1:A3", by: [{ col: "A" }] }]);
  assert.deepEqual(["A1", "A2", "A3"].map((a) => m.sheets.s1.cells[a].v), [1, 3, "Qty"]);
});

test("cells.copy with values: true copies what formulas show, also one written in the same batch", async () => {
  const id = await sheet();
  const r = await ok("edit_sheet", { id, ops: [
    { op: "cells.format", range: "D2:D4", fmt: "$#,##0.00" }, { op: "cells.set", at: "B2", values: [[4]] }, { op: "cells.set", at: "E4", values: [["=1/0"]] },
    { op: "cells.set", at: "L1", values: [["=SEQUENCE(3)"]] }, { op: "cells.copy", from: "D1:E4", to: "G1", values: true }, { op: "cells.copy", from: "L1:L3", to: "M1", values: true },
  ] });
  const { cells } = (await files(id)).sheets.s1;
  assert.deepEqual([cells.G1, cells.G2, cells.G4, cells.H4], [{ v: "Total" }, { v: 10, fmt: "$#,##0.00" }, { v: 9, fmt: "$#,##0.00" }, { f: "=#DIV/0!" }]);
  assert.deepEqual([cells.M1.v, cells.M2.v, cells.M3.v], [1, 2, 3]);
  assert.equal(cells.H2, undefined);
  assert.match(JSON.stringify(r.shows), /\$10\.00/);
  // the target's own number format stays, and the formulas stay where they were
  await ok("edit_sheet", { id, ops: [{ op: "cells.format", range: "I2", fmt: "0" }, { op: "cells.copy", from: "D2", to: "I2", values: true }] });
  assert.deepEqual((await files(id)).sheets.s1.cells.I2, { v: 10, fmt: "0" });
  assert.equal((await files(id)).sheets.s1.cells.D2.f, "=B2*C2");
});

test("protection comes off a part of a range, and a whole tab says it is one", () => {
  const cut = (from, g) => rangesWithout([from].map(parseRange), parseRange(g)).map(rangeText);
  assert.deepEqual(cut("A1:D4", "B2:C3"), ["A1:D1", "A2:A3", "D2:D3", "A4:D4"]);
  assert.deepEqual(cut("A1:D4", "F1"), ["A1:D4"]);
  assert.deepEqual(cut("A1:D4", "A:D"), []);
  assert.deepEqual(cut("A:A", "A1"), ["A2:A1048576"]);
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } }, was = [];
  const run = (...ops) => applySheetOps(m, ops, { engine: createEngine(m) });
  run({ op: "protect.range", range: "A2:A3" }, { op: "cells.format", range: "C1:C2", protected: true });
  const { undo } = run({ op: "protect.range", range: "A2:C2", on: false });
  assert.deepEqual([m.sheets.s1.protectedRanges, m.sheets.s1.cells], [["A3"], { C1: { protected: true } }]);
  run(...undo);
  assert.deepEqual([m.sheets.s1.protectedRanges, Object.keys(m.sheets.s1.cells)], [["A2:A3"], ["C1", "C2"]]);
  run({ op: "sheet.protect" });
  assert.throws(() => run({ op: "protect.range", range: "A2", on: false }), /the whole tab “Sheet1” is protected/);
});

test("set_cells answers a long write with its first and last rows, and errors in between by name", async () => {
  const id = await sheet(), long = Array.from({ length: 1000 }, (_, i) => [`Row ${i + 1}`, i === 500 ? "=1/0" : i]);
  const said = await ok("set_cells", { id, at: "J3", values: long });
  assert.match(said, /^Set J3:K1002\. It shows:\n/);
  assert.match(said, /\n {3}7 \| Row 5 +\| 4\n… 993 more rows \(get_sheet shows them\)\n1001 \| Row 999 +\| 998\n1002 \| Row 1000 \| 999\n/);
  assert.match(said, /that now show an error:\n“Sheet1” K503 #DIV\/0! =1\/0/);
  assert.ok(said.length < 800, String(said.length));
  assert.match(await ok("set_cells", { id, at: "J3", values: long.slice(0, 25) }), /\n27 \| Row 25/);      // 50 cells: all of them
});
