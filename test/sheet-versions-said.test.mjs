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

test("cells changed scattered over a big sheet (every other one): put into blocks quickly", () => {
  const at = [];
  for (let r = 1; r <= 4000; r++) for (let c = 0; c < 26; c++) if ((r + c) % 2) at.push(`${String.fromCharCode(65 + c)}${r}`);
  const t = real(), blocks = spans(at);
  assert.ok(real() - t < 1000, `${real() - t} ms`);
  assert.equal(blocks.length, 52000);
  assert.deepEqual(blocks.slice(0, 3), ["A1", "C1", "E1"]);
});

test("the version list works words out for a short while a look; the rest come on the next look", async () => {
  const { me } = P, id = await me.make("sheet", "Counts");
  for (let k = 0; k < 6; k++) { later(); await me.sheet(id, { op: "cells.set", at: `A${k + 1}`, values: [[k]] }); }
  // a slow look: every reading of the clock 400 ms on
  let slow = ahead;
  Date.now = () => real() + (slow += 400);
  const first = await me.call("GET", `${me.at(id)}/sheet/versions`);
  ahead = slow + 60000; Date.now = () => real() + ahead;
  const worded = (l) => l.filter((v) => v.changes).length;
  assert.ok(worded(first) < 5, JSON.stringify(first.map((v) => v.changes)));
  const next = await me.call("GET", `${me.at(id)}/sheet/versions`);
  assert.deepEqual(next.slice(0, 5).map((v) => v.changes), ["A6 on “Sheet1”", "A5 on “Sheet1”", "A4 on “Sheet1”", "A3 on “Sheet1”", "A2 on “Sheet1”"]);
});

test("an older version too heavy to work out in the time a sheet has: read in that time, the rest said", async () => {
  const { me } = P, id = await me.make("sheet", "Heavy"), N = 3000;
  later(); await me.sheet(id, { op: "cells.set", at: "A1", values: Array.from({ length: N }, (_, i) => [i]) });
  later(); await me.sheet(id, { op: "cells.set", at: "B1", values: Array.from({ length: N }, () => [`=SUM(A$1:A$${N})`]) });
  later(); await me.sheet(id, { op: "cells.set", at: "B1", values: Array.from({ length: N }, () => [""]) });
  later(); await me.sheet(id, { op: "cells.set", at: "D1", values: [["later"]] });
  const list = await me.call("GET", `${me.at(id)}/sheet/versions`), old = list[2]; // the formulas, before they were cleared (newest first: D1, the clearing, the formulas)
  const was = process.env.OPENRENDER_SHEET_WORK_MS;
  process.env.OPENRENDER_SHEET_WORK_MS = "5";
  // the clock goes on 3 ms each time it is read, so 5 ms are up after a formula or two however fast this machine is
  // (on the real clock a quick run sometimes worked B1:B5 out in time, and "takes too long" wasn't said)
  let tick = ahead;
  Date.now = () => real() + (tick += 3);
  try {
    const r = await me.call("GET", `${me.at(id)}/sheet/values?version=${old.id}&range=B1:B${N}&max=20000`);
    assert.match(String(r.heavy), /takes too long to work out here: [\d,]+ formulas, from B\d+ on, show #ERROR!/);
    assert.match(await A.run("get_sheet", { id, version: old.id, range: "B1:B5" }), /takes too long to work out here/);
  } finally {
    ahead = tick + 60000; Date.now = () => real() + ahead;
    if (was == null) delete process.env.OPENRENDER_SHEET_WORK_MS; else process.env.OPENRENDER_SHEET_WORK_MS = was;
  }
});

test("a cell's history works its versions out for a second at most; older ones are said, not read", async () => {
  const { me } = P, id = await me.make("sheet", "Cell past");
  for (let k = 0; k < 6; k++) { later(); await me.sheet(id, { op: "cells.set", at: "A1", values: [[k * 10]] }); }
  const all = await me.call("GET", `${me.at(id)}/sheet/history?sheet=Sheet1&cell=A1`);
  assert.deepEqual(all.map((h) => h.text), ["50", "40", "30", "20", "10", "0"]);
  let slow = ahead;
  Date.now = () => real() + (slow += 400);
  const cut = await me.call("GET", `${me.at(id)}/sheet/history?sheet=Sheet1&cell=A1`);
  ahead = slow + 60000; Date.now = () => real() + ahead;
  assert.ok(cut.length < 6, JSON.stringify(cut));
  assert.deepEqual(cut.at(-1), { more: true, at: cut.at(-1).at, text: "Older versions take too long to work out here" });
});
