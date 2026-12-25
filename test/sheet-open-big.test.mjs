// Opening a big sheet: its file's cells are taken as they are when nothing in them needs fitting, a cell's name is read
// letter by letter, and the page's one line of description doesn't have the whole sheet read a second time.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { normalizeSheet, emptySheet, emptyBook } from "../viewer/sheet-ops.js";
import { sheetText } from "../lib/sheet-text.mjs";
import { parseAddr, addr } from "../viewer/sheet-formula.js";
import { openSearch } from "../lib/search.mjs";

const copy = (x) => JSON.parse(JSON.stringify(x));

test("a file's cells come out the same whether they are taken as they are or gone through", () => {
  const good = { A1: { v: "Item" }, B2: { v: 3.5, fmt: "0.00" }, C3: { f: "=A1&B2" }, D4: { v: true, s: { b: true, fill: "#ffee00" } }, ZZ9: { v: "x", type: "dropdown", options: [{ label: "x" }] }, E5: {} };
  const own = copy({ ...emptySheet(), cells: good }), was = own.cells;
  assert.equal(normalizeSheet(own, { own: true }).cells, was, "none of them put in another object");
  assert.deepEqual(normalizeSheet({ ...emptySheet(), cells: good }).cells, was);
  assert.notEqual(normalizeSheet(own).cells, was, "somebody else's sheet is copied");
  for (const odd of [{ a1: { v: 1 } }, { $B$2: { v: 1 } }, { A1: "text" }, { A1: "=B1" }, { A1: 4 }, { A1: null }, { A1: [1] }, { A0: { v: 1 } }, { AAAA1: { v: 1 } }, { XFD1048576: { v: 1 } }, { XFE1: { v: 1 } }, { A1048577: { v: 1 } }, { A1: { v: { error: "#REF!" } } },
    { A1: { f: "B1" } }, { A1: { f: "=" } }, { A1: { v: 1, fmt: 3 } }, { A1: { v: 1, s: { b: "yes" } } }, { A1: { v: 1, type: "nothing" } }, { A1: { v: 1, note: " " } }, { A1: { v: 1, link: "javascript:alert(1)" } }, { A1: { v: null } }, { A1: { v: 1, more: 2 } }]) {
    const cells = { B7: { v: 2 }, ...odd };
    assert.deepEqual(normalizeSheet(copy({ cells }), { own: true }).cells, normalizeSheet(copy({ cells })).cells, JSON.stringify(odd));
  }
});

test("a cell's name, plain and in every other way it may be written", () => {
  for (const [r, c] of [[0, 0], [8, 25], [99, 26], [1048575, 16383], [7, 701], [7, 702]]) assert.deepEqual(parseAddr(addr(r, c)), { r, c });
  assert.deepEqual(["b7", "$B$7", " B7 ", "B07"].map(parseAddr), Array(4).fill({ r: 6, c: 1 }));
  for (const t of ["", "A", "7", "A0", "XFE1", "A1048577", "AAAA1", "A1B", "A1.5", "A 1", "É1", null, 7]) assert.equal(parseAddr(t), null, String(t));
});

test("a big sheet isn't read for its page's description; a small one is, a moment later", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-big-sheet-"));
  try {
    const put = (id, rows) => {
      const cells = {}; for (let r = 0; r < rows; r++) for (let c = 0; c < 4; c++) cells[addr(r, c)] = { v: `row ${r} of the list, ${c}` };
      fs.mkdirSync(path.join(dir, id, "project/sheets"), { recursive: true });
      fs.writeFileSync(path.join(dir, id, "project/sheet.json"), JSON.stringify(emptyBook()));
      fs.writeFileSync(path.join(dir, id, "project/sheets/s1.json"), sheetText({ ...emptySheet(), cells }));
    };
    put("small", 5); put("big", 14000);
    const read = [], store = { artifactsDir: dir, list: () => [], rootOf: (id) => { read.push(id); return path.join(dir, id); }, get: (id) => ({ id, type: "sheet", title: id, updatedAt: "2026-01-01" }) };
    const search = openSearch({ store, dataDir: dir }), later = () => new Promise((r) => setTimeout(r, 60));
    assert.deepEqual([search.firstWords("small"), search.firstWords("big")], [[], []]);
    await later();
    assert.match(search.firstWords("small")[0], /^row 0 of the list, 0 · row 0/);
    assert.deepEqual(search.firstWords("big"), []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
