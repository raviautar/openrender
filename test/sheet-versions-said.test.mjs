// A sheet's versions say what each one changed, in a few words; an agent reads an older version's cells with get_sheet.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { people } from "./over-cases.mjs";
import { cellDiff, diffWords, spans } from "../viewer/sheet-diff.js";
import { emptyBook, emptySheet, applySheetOps } from "../viewer/sheet-ops.js";

let S, P, A;
before(async () => { S = await startServer({ watch: false, browser: null }); P = people(S); A = P.agent(); });
after(async () => { await S.stop(); });
// a minute and more later: the next write starts a version of its own
const real = Date.now;
let ahead = 0;
const later = () => { ahead += 2 * 60 * 1000; Date.now = () => real() + ahead; };
after(() => { Date.now = real; });

test("each version says which cells it changed, and get_sheet reads one as it was", async () => {
  const { me } = P, id = await me.make("sheet", "Stock");
  await me.sheet(id, { op: "cells.set", at: "A1", values: [["Item", "Qty"], ["Pens", 59], ["Pads", 36], ["Ink", 4], ["Tape", 41], ["Glue", 66]] });
  later();
  await me.sheet(id, { op: "cells.set", at: "B3", values: [[20], [15]] }, { op: "cells.set", at: "D1", values: [["Note"]] });
  later();
  await me.sheet(id, { op: "sheet.add", name: "Orders" });
  const list = await me.call("GET", `${me.at(id)}/sheet/versions`);
  assert.deepEqual(list.slice(0, 2).map((v) => v.changes), ["tab “Orders” added", "D1 and B3:B4 on “Sheet1”"]);
  // the agent: the words in list_versions, and the cells of the one before the mistake
  const said = await A.run("list_versions", { id });
  assert.match(said, /"changes": "D1 and B3:B4 on “Sheet1”"/);
  const before = list[2].id, old = await A.run("get_sheet", { id, version: before });
  assert.match(old, new RegExp(`as it was in version ${before}, not now`));
  assert.match(old, /Pads\s*\|\s*36/);
  assert.match(await A.run("get_sheet", { id }), /Pads\s*\|\s*20/);
});

test("the words: blocks of cells, tabs added, deleted and renamed", () => {
  assert.deepEqual(spans(["D11", "D12", "D13", "E11", "E12", "E13", "G2"]), ["G2", "D11:E13"]);
  const a = { book: emptyBook("Stock"), sheets: { s1: emptySheet() } };
  applySheetOps(a, [{ op: "cells.set", sheet: "s1", at: "A1", values: [[1], [2]] }]);
  const b = JSON.parse(JSON.stringify(a));
  applySheetOps(b, [{ op: "cells.set", sheet: "s1", at: "A2", values: [[3]] }, { op: "sheet.rename", sheet: "s1", name: "Stock 2" }]);
  assert.deepEqual(cellDiff(a, b).map((d) => [d.at, d.was.v, d.now.v]), [["A2", 2, 3]]);
  assert.equal(diffWords(a, b), "A2 on “Stock 2”; tab “Stock” renamed “Stock 2”");
});
