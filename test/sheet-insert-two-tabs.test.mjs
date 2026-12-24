// Two tabs. This tab writes a formula reading one row on another tab; before it is saved, the other tab's
// rows put in land (as the sort's case beside it, sheet-sort-follow-tabs). The formula must read the row it was written for.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, sleep, until, net, key, $ } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

after(() => setTimeout(() => process.exit(), 50));
process.env.OPENRENDER_FSYNC ??= "0";
const X = () => hooks.X;

test("a formula written here before hearing the other tab's rows put in reads the row it was written for", async () => {
  const p = await openSheet([
    { op: "cells.set", at: "A1", values: [["Name", "Amount"], ["Cleo", 3], ["Ana", 1], ["Ben", 2], ["Dee", 4]] },
    { op: "sheet.add", name: "Other", id: "s2" },
  ]);
  try {
    let release, held = new Promise((r) => { release = r; });
    net.gate = async (url, o, go) => { if (o.method === "POST" && url.includes("/sheet/ops")) await held; return go(); };
    X().apply([{ op: "cells.set", sheet: "s2", at: "A1", values: [["=Sheet1!A4"]] }]);      // Ben, as this tab sees it
    assert.equal(X().G.engine.value("s2", 0, 0), "Ben");
    // the other tab sorts by Amount, with follow: Ana 1, Ben 2, Cleo 3, Dee 4
    const { hear } = await p.agent([{ op: "rows.insert", sheet: "s1", at: 1, count: 1 }]);
    hear(); await sleep(300);
    release(); net.gate = null;
    await until(async () => (await p.cells("s2")).A1 != null);
    await sleep(500);
    const f = (await p.cells("s2")).A1, m = await p.model();
    const row = Number(f.match(/\d+$/)[0]);
    console.log("server Other!A1 =", f, "reads", m.sheets.s1.cells["A" + row].v, "; page shows", X().G.engine.value("s2", 0, 0));
    assert.equal(m.sheets.s1.cells["A" + row].v, "Ben");
    assert.equal(X().G.engine.value("s2", 0, 0), "Ben");
  } finally { net.gate = null; await p.stop(); }
});
