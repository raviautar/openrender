// TODAY() and NOW() on the server: an agent, a dashboard and a file that goes out get today's figures, also from a sheet
// nobody has changed for days. No server started; the clock is moved on by hand. Made-up figures.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { openStore } from "../lib/store.mjs";
import { openSheets } from "../lib/sheets.mjs";
import { tempDirs } from "./helpers.mjs";

const real = Date.now;
let dirs, store, sheets, at = real();
before(() => { dirs = tempDirs(); store = openStore(dirs); sheets = openSheets({ store }); Date.now = () => at; });
after(() => { Date.now = real; dirs.cleanup(); });
const clock = (iso) => { at = Date.parse(iso); };
const made = (ops) => { const id = store.create({ type: "sheet", title: "Invoices" }).id; sheets.ops(id, ops); return id; };

test("a sheet nobody changes says today's figures to an agent, a dashboard and a file, not those of its last change", () => {
  clock("2026-12-24T15:00:00Z");
  const id = made([{ op: "book.update", timeZone: "UTC" }, { op: "cells.set", at: "A1", values: [["Due", "Days late", "Open"], ["2026-12-20", "=TODAY()-A2", 500], ["2026-12-24", "=TODAY()-A3", 1200], ["Late now", '=SUMIFS(C2:C3,A2:A3,"<"&TODAY())', "=RAND()"]] }]);
  const read = () => { const v = sheets.values(id, { range: "A1:C4" }).rows; return [v[1][1], v[2][1], v[3][1]]; };
  assert.deepEqual(read(), ["4", "0", "500"]);
  const chance = sheets.values(id, { range: "C4" }).rows[0][0];
  clock("2026-12-29T15:00:00Z");
  assert.deepEqual(read(), ["9", "5", "1700"]);
  clock("2026-12-29T23:59:50Z");
  assert.deepEqual(sheets.rows(id, { range: "A1:C3" }).rows.map((r) => r["Days late"]), [9, 5]);
  clock("2026-12-30T00:00:05Z");      // midnight, seconds after the last read
  assert.deepEqual(sheets.rows(id, { range: "A1:C3" }).rows.map((r) => r["Days late"]), [10, 6]);
  clock("2026-12-31T09:00:00Z");
  assert.match(String(sheets.exportFile(id, "csv").body), /2026-12-20,11,500/);
  assert.equal(sheets.values(id, { range: "C4" }).rows[0][0], chance, "a random number stays until the sheet changes");
});

test("a new sheet has the time zone of the person who makes it, or this machine's, and TODAY() is that day for everyone", () => {
  const tz = process.env.TZ;
  const zone = (o) => { const id = store.create({ type: "sheet", title: "Days", ...o }).id; sheets.ops(id, [{ op: "cells.set", at: "A1", values: [["=TEXT(TODAY(),\"yyyy-mm-dd\")"]] }]); return [sheets.live(id).model.book.timeZone, sheets.values(id, { range: "A1" }).rows[0][0]]; };
  try {
    clock("2026-12-30T03:00:00Z");
    process.env.TZ = "Asia/Tokyo";
    assert.deepEqual(zone({ timeZone: "America/Los_Angeles" }), ["America/Los_Angeles", "2026-12-29"]);
    assert.deepEqual(zone({}), ["Asia/Tokyo", "2026-12-30"], "made by an agent");
    assert.deepEqual(zone({ timeZone: "Mars/Base" }), ["Asia/Tokyo", "2026-12-30"]);
    process.env.TZ = "UTC";      // a server that isn't where its people are
    assert.deepEqual(zone({}), [null, "2026-12-30"]);
    assert.deepEqual(zone({ timeZone: "UTC" }), ["UTC", "2026-12-30"], "a person who is there");
  } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
});
