// A server that is up for months: what it keeps in memory has an end (thumbs.test.mjs has the pictures it gave up on,
// live-stream.test.mjs the pages long gone, tidy.test.mjs the disk).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openStore } from "../lib/store.mjs";
import { openSheets } from "../lib/sheets.mjs";

test("the workbooks in memory are the ones used last; one that went is read again, with everything in it", (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-test-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const store = openStore({ dataDir: path.join(base, "data"), canvasesDir: path.join(base, "canvases") });
  const sheets = openSheets({ store, cacheBytes: 9000 }), as = { as: "agent" };
  const words = (w) => Array.from({ length: 60 }, (_, i) => [`${w} ${i}`, i, `=B${i + 1}*2`]);
  const ids = ["a", "b", "c", "d"].map((w) => { const { id } = store.create({ type: "sheet", title: w }); sheets.ops(id, [{ op: "cells.set", at: "A1", values: words(w) }], as); return id; });
  assert.ok(sheets.held().length < 4, `${sheets.held().length} of 4 held`);
  assert.equal(sheets.held().at(-1), ids[3]);
  assert.equal(sheets.read(ids[0]).sheets.s1.cells.A60.v, "a 59");
  assert.equal(sheets.held().at(-1), ids[0], "used last");
  sheets.ops(ids[1], [{ op: "cells.set", at: "B60", values: [[500]] }], as);
  assert.equal(sheets.live(ids[1]).engine.value("s1", 59, 2), 1000);
  assert.equal(sheets.versions(ids[1]).length >= 1, true);
  // one larger than the room there is stays while it is in hand
  const big = openSheets({ store, cacheBytes: 1 });
  big.read(ids[2]); big.read(ids[3]);
  assert.deepEqual(big.held(), [ids[3]]);
});
