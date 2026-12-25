// A sheet opened after a server start: the page gets what is in the files, and nothing is worked out on the server for it
// (40,000 rows took 1.1 s of processor time, now a third). The values are there as soon as something asks for one, also
// after edits that came first. Made-up words.
import test from "node:test";
import assert from "node:assert/strict";
import { startServer, ROOT } from "./helpers.mjs";
import { createApp } from "../lib/http.mjs";
import { modelKey } from "../lib/sheet-files.mjs";

test("a page's reading works nothing out; a value asked for later is right, also after an edit", async () => {
  const s = await startServer({ watch: false }), more = [];
  try {
    let app = s.app;
    const id = app.store.create({ type: "sheet", title: "Orders" }).id, author = { name: "You", kind: "person" };
    app.sheets.ops(id, [{ op: "cells.set", at: "A1", values: [["Qty", "Price", "Total"], [2, 5, "=A2*B2"], [3, 4, "=A3*B3"], ["", "", "=SUM(C2:C3)"]] }], { author });
    // the same folder with nothing in memory yet
    const again = () => { app = createApp({ root: ROOT, dataDir: s.dataDir, canvasesDir: s.canvasesDir, watch: false }); more.push(app); };
    const made = () => app.store.sheetInHand(id, modelKey(app.store.rootOf(id)))?.made;
    const value = (cell) => JSON.stringify(app.sheets.values(id, { range: cell }));
    again();
    const got = app.sheets.read(id);
    assert.equal(Object.values(got.sheets)[0].cells.C4.f, "=SUM(C2:C3)");
    assert.equal(made(), false, "nothing was worked out for it");
    assert.match(value("C4"), /22/);
    assert.equal(made(), true);
    // an edit is the first thing that comes after a start
    again();
    app.sheets.read(id);
    app.sheets.ops(id, [{ op: "cells.set", at: "A2", values: [[10]] }], { author });
    assert.match(value("C4"), /62/);
  } finally { for (const a of more) await a.close(); await s.stop(); }
});
