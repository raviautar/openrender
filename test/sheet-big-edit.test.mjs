// One cell in a long sheet: the sheet isn't read and worked out again for its picture in the list, it is stored once, and
// its file is written in the same order as ever.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { hosted } from "./fake-supabase.mjs";
import { normalizeSheet } from "../viewer/sheet-ops.js";
import { sheetText } from "../lib/sheet-text.mjs";
import { parseAddr } from "../viewer/sheet-formula.js";

test("an edit of a long sheet on the hosted site doesn't read it again for its picture, which is right, and stores it once", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("sheet", "Orders"), ops = (list) => a.call("POST", `/api/artifacts/${id}/sheet/ops`, { client: "p", ops: list });
  const rows = await ops([{ op: "cells.set", at: "A1", values: [["Item", "Price", "Double"], ...Array.from({ length: 9000 }, (_, i) => [`Bread for the market, order ${i} of this summer`, i, `=B${i + 2}*2`])] }]);
  assert.equal(rows.status, 200, JSON.stringify(rows.body).slice(0, 200));
  await ops([{ op: "cells.set", at: "B3", values: [[5]] }]);
  let read = 0;
  const was = fs.readFileSync;
  fs.readFileSync = function (f, ...x) { if (/\/sheets\/s1\.json$/.test(String(f))) read++; return was.call(this, f, ...x); };
  t.after(() => { fs.readFileSync = was; });
  const r = await ops([{ op: "cells.set", at: "B2", values: [[21]] }]);
  fs.readFileSync = was;
  assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 200));
  assert.equal(read, 2, `its file was read ${read} times: for its hash and to store it`);
  const big = Object.entries(w.row(id).content.blobs).filter(([f]) => f === "project/sheets/s1.json");
  assert.equal(big.length, 1);
  assert.equal([...w.db.files.keys()].filter((f) => w.db.files.get(f).length === big[0][1].size).length, 1, "stored once");
  assert.deepEqual(w.row(id).card.preview.rows[1].slice(0, 3).map((c) => c.t), ["Bread for the market, order 0 of this sum".slice(0, 40), "21", "42"]);
});

test("a sheet's file goes row by row, whatever order its cells came in", () => {
  const at = ["B2", "A10", "AA1", "A2", "Z1", "A1", "C10", "B1"], S = normalizeSheet({ cells: Object.fromEntries(at.map((k) => [k, { v: k }])) });
  const order = Object.keys(JSON.parse(sheetText({ ...S, cells: Object.fromEntries(at.map((k) => [k, { v: k }])) })).cells);
  assert.deepEqual(order, ["A1", "B1", "Z1", "AA1", "A2", "B2", "A10", "C10"]);
  const sorted = [...at].sort((a, b) => { const x = parseAddr(a), y = parseAddr(b); return x.r - y.r || x.c - y.c; });
  assert.deepEqual(order, sorted);
});
