// A number or a chart on a slide follows its cells in the sheet the way the sheet's own formulas do: rows and columns put
// in, taken out and moved, rows sorted, a tab renamed or another put in front. When its cells are gone it says so and keeps
// its number, offering nothing to take. Take writes the number with where its cell is now. A number from before this
// (no tab, no moment) whose old figure now stands elsewhere offers nothing either. Made-up numbers.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { figureTags, staleFigures, setFigure, valuesGot, sayFigure } from "../viewer/sheet-figures.js";
import { chartTags, staleCharts, redraw } from "../viewer/chart-from.js";
import { track } from "../lib/sheet-track.mjs";

let S, T;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  const client = {
    async call(method, p, body, { raw = false, type } = {}) {
      const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
      if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
      return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
    },
  };
  T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
});
after(async () => { await S.stop(); });

const ok = async (name, args) => { const s = await T.call(name, args); try { return JSON.parse(s); } catch { return s; } };
const post = async (p, body) => { const r = await fetch(`${S.url}${p}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };
const slideText = async (id, file) => (await fetch(`${S.url}/api/artifacts/${id}/files/project/${file}`)).text();
// The page's way of reading a sheet (viewer/chart-line.js sheetRows).
const get = (sheet, tab, range, at = null) => fetch(`${S.url}/api/artifacts/${sheet}/sheet/values?${new URLSearchParams({ range, raw: "1", ...(tab ? { sheet: tab } : {}), ...(at ? { since: `${at.run}:${at.seq}` } : {}) })}`).then((r) => r.json()).then(valuesGot);
const CSV = "Region,Sold,Target\nNorth,100,90\nCentral,50,60\nSouth,80,70\nWest,30,40\n";

// A sheet and a slide with North's Sold (B2), the sum of Sold (B2:B5) and a chart of A1:B5, as an agent writes them.
async function setup() {
  const s = await post("/api/artifacts", { type: "sheet", title: "Made-up sales" });
  await fetch(`${S.url}/api/artifacts/${s.id}/sheet/import?format=csv&file=s.csv`, { method: "POST", body: CSV });
  const tab = (await get(s.id, null, "A1")).sheet;
  const { id } = await ok("create_artifact", { type: "slides", title: "Sales talk" });
  const r = await ok("add_slide", { id, html: `<h2 class="t-h2">North</h2><p class="t-display" data-oa-from='{"sheet": "${s.id}", "cell": "B2"}'></p><p>All of it: <span data-oa-from='{"sheet": "${s.id}", "sum": "B2:B5"}'></span></p><svg width="1200" height="500" data-oa-chart='{"type":"bar","title":"Sold","from":{"sheet":"${s.id}","range":"A1:B5"}}'></svg>` });
  const file = (await ok("get_deck", { id })).slides.find((x) => x.id === r.added).file;
  return { sheet: s.id, tab, deck: id, slide: r.added, file };
}
const ops = (k, list) => post(`/api/artifacts/${k.sheet}/sheet/ops`, { ops: list.map((o) => ({ sheet: k.tab.id, ...o })) });

test("filled in, a number and a chart keep their tab's id and when the sheet was read", async () => {
  const k = await setup(), text = await slideText(k.deck, k.file);
  const [cell, sum] = figureTags(text);
  assert.equal(cell.text, "100");
  assert.equal(sum.text, "260");
  for (const f of [cell.from, sum.from, chartTags(text)[0].spec.from]) {
    assert.equal(f.tab, k.tab.id);
    assert.equal(typeof f.at?.run, "string");
    assert.ok(Number.isInteger(f.at?.seq));
  }
});

// Each move, where North's Sold (B2), the sum (B2:B5) and the chart (A1:B5) are after it, or why they are gone.
const MOVES = [
  ["a row put in under the names", [{ op: "rows.insert", at: 2 }], { cell: "B3", sum: "B3:B6", range: "A1:B6" }],
  ["a row put in under North", [{ op: "rows.insert", at: 3 }], { cell: "B2", sum: "B2:B6", range: "A1:B6" }],
  ["rows put in over everything", [{ op: "rows.insert", at: 1, count: 2 }], { cell: "B4", sum: "B4:B7", range: "A3:B7" }],
  ["Central's row deleted", [{ op: "rows.delete", at: 3 }], { cell: "B2", sum: "B2:B4", range: "A1:B4" }],
  ["North's row deleted", [{ op: "rows.delete", at: 2 }], { cell: null, gone: /its row was deleted/, sum: "B2:B4", range: "A1:B4" }],
  ["a column put in before Sold", [{ op: "cols.insert", at: "B" }], { cell: "C2", sum: "C2:C5", range: "A1:C5" }],
  ["the Target column deleted", [{ op: "cols.delete", at: "C" }], { cell: "B2", sum: "B2:B5", range: "A1:B5" }],
  ["the Sold column deleted", [{ op: "cols.delete", at: "B" }], { cell: null, gone: /its column was deleted/, sum: null, sumGone: /its columns were deleted/, range: null }],
  ["North's row moved under West", [{ op: "rows.move", at: 2, to: 6 }], { cell: "B5", sum: "B2:B5", range: "A1:B5" }],
  ["the Sold column moved to the end", [{ op: "cols.move", at: "B", to: "D" }], { cell: "C2", sum: "C2:C5", range: null }],
  ["the rows sorted by Sold, smallest first", [{ op: "sort", range: "A2:C5", by: [{ col: "B" }] }], { cell: "B5", sum: "B2:B5", range: "A1:B5" }],
  ["the tab renamed", [{ op: "sheet.rename", name: "Sales 2026" }], { cell: "B2", sum: "B2:B5", range: "A1:B5" }],
];

for (const [name, list, want] of MOVES) {
  test(`${name}: the slide's number and chart follow their cells`, async () => {
    const k = await setup();
    await ops(k, list);
    let text = await slideText(k.deck, k.file);
    // Nothing changed but where the cells are: nothing to take, or what is gone said, with nothing to take.
    const behind = await staleFigures(text, get);
    const cell = behind.find((f) => f.from.cell), sum = behind.find((f) => f.from.sum);
    if (want.cell) assert.equal(cell, undefined, cell && sayFigure(cell));
    else { assert.equal(cell.now, null, "nothing to take"); assert.match(cell.gone, want.gone); assert.match(sayFigure(cell), /the slide keeps 100/); }
    if (want.sum) assert.ok(!sum || (sum.now != null && sum.to.sum === want.sum), sum && sayFigure(sum));
    else { assert.equal(sum.now, null); assert.match(sum.gone, want.sumGone); }
    // The chart reads its range where it is now: a row put in inside it is a point more, as on the sheet's own chart.
    const [ch0] = await staleCharts(text, get);
    if (want.range && ch0) { assert.ok(ch0.now, JSON.stringify(ch0.changes)); assert.equal(ch0.now.from.range, want.range); }
    if (!want.range && ch0) assert.equal(ch0.now, null);

    // North's number changes where it is now: Take puts that one in, with its place.
    if (!want.cell) return;
    const c = want.cell.charCodeAt(0) - 65, r = Number(want.cell.slice(1));
    await ops(k, [{ op: "cells.set", at: want.cell, values: [[125]] }]);
    text = await slideText(k.deck, k.file);
    const [f] = (await staleFigures(text, get)).filter((x) => x.from.cell);
    assert.equal(f.now, "125", sayFigure(f));
    assert.equal(f.to.cell, want.cell);
    if (want.cell !== "B2") assert.match(sayFigure(f), new RegExp(`B2, now ${want.cell}`));
    text = setFigure(text, f.index, f.now, f.to);
    const t = figureTags(text)[f.index];
    assert.equal(t.text, "125");
    assert.equal(t.from.cell, want.cell);
    assert.ok(t.from.at.seq > 0 && c >= 0 && r > 0);
    // and the chart drawn again holds the moved cells' numbers
    const [ch] = await staleCharts(text, get);
    if (want.range) {
      assert.ok(ch?.now, "the chart says North changed");
      assert.equal(ch.now.from.range, want.range);
      assert.ok(ch.now.series[0].values.includes(125));
      const again = redraw(text, ch.index, ch.now, {});
      assert.equal(chartTags(again)[0].spec.from.range, want.range);
    }
  });
}

test("another tab put in front, with last year's numbers where these were: the slide still reads its own tab", async () => {
  const k = await setup();
  await ops(k, [{ op: "sheet.add", name: "2025", at: 0, id: "t2025" }]);
  await post(`/api/artifacts/${k.sheet}/sheet/ops`, { ops: [{ op: "cells.set", sheet: "t2025", at: "A1", values: [["Region", "Sold"], ["North", 70]] }] });
  const text = await slideText(k.deck, k.file);
  assert.deepEqual((await staleFigures(text, get)).map(sayFigure), []);
  assert.deepEqual(await staleCharts(text, get), []);
});

test("the tab deleted: the number says so and keeps its number, nothing to take", async () => {
  const k = await setup();
  await ops(k, [{ op: "sheet.add", name: "Other", id: "tother" }]);
  await ops(k, [{ op: "sheet.delete" }]);
  const text = await slideText(k.deck, k.file);
  const behind = await staleFigures(text, get);
  assert.equal(behind.length, 2);
  for (const f of behind) { assert.equal(f.now, null); assert.match(f.gone, /its tab was deleted/); }
  const [c] = await staleCharts(text, get);
  assert.equal(c.now, null);
  assert.match(c.changes[0], /its tab was deleted/);
  // get_deck says the same to an agent
  const d = await ok("get_deck", { id: k.deck });
  const s = d.slides.find((x) => x.id === k.slide);
  assert.ok(JSON.stringify(s).includes("is gone from the sheet: its tab was deleted"), JSON.stringify(s));
});

test("an agent's emptied number is filled again from where its cell is now", async () => {
  const k = await setup();
  await ops(k, [{ op: "rows.insert", at: 2 }, { op: "cells.set", at: "B3", values: [[140]] }]);
  let text = await slideText(k.deck, k.file);
  const t = figureTags(text)[0];
  text = text.slice(0, t.at) + t.open + `</${t.tag}>` + text.slice(t.end);
  await ok("write_slide", { id: k.deck, slide: k.slide, html: text });
  const now = figureTags(await slideText(k.deck, k.file))[0];
  assert.equal(now.text, "140");
  assert.equal(now.from.cell, "B3");
});

test("a number from before (no tab, no moment): when its old figure now stands elsewhere in its column, nothing is offered", async () => {
  const k = await setup();
  const old = `<p data-oa-from='{"sheet": "${k.sheet}", "cell": "B2"}'>100</p><p data-oa-from='{"sheet": "${k.sheet}", "cell": "B4"}'>80</p>`;
  await ops(k, [{ op: "rows.insert", at: 2 }, { op: "cells.set", at: "B5", values: [[85]] }]);
  const behind = await staleFigures(old, get);
  const [north, south] = [behind.find((f) => f.from.cell === "B2"), behind.find((f) => f.from.cell === "B4")];
  assert.equal(north.now, null, "the empty new row isn't offered");
  assert.equal(north.elsewhere, "B3");
  assert.match(sayFigure(north), /now stands in B3/);
  // B4 is Central's 50 now; South's 80 became 85 in B5, so it isn't found: offered as before, with its place for next time
  assert.equal(south.now, "50");
  assert.ok(south.to.at && south.to.tab === k.tab.id);
});

test("a number from before with no tab, a tab with last year's numbers put first: nothing is offered", async () => {
  const k = await setup();
  await ops(k, [{ op: "sheet.add", name: "2025", at: 0, id: "t2025" }]);
  await post(`/api/artifacts/${k.sheet}/sheet/ops`, { ops: [{ op: "cells.set", sheet: "t2025", at: "A1", values: [["Region", "Sold"], ["North", 70]] }] });
  const old = `<p data-oa-from='{"sheet": "${k.sheet}", "cell": "B2"}'>100</p>`;
  const [f] = await staleFigures(old, get);
  assert.equal(f.now, null);
  assert.match(f.elsewhere, /B2 of tab Sheet|B2 of tab/);
});

test("track: a cell and a range through every kind of move, as formulas go", () => {
  const sh = "s1";
  assert.deepEqual(track([{ sheet: sh, axis: "rows", at: 1, count: 1 }], { sheet: sh, range: "B2" }), { sheet: sh, range: "B3" });
  assert.deepEqual(track([{ sheet: "s2", axis: "rows", at: 0, count: 5 }], { sheet: sh, range: "B2" }), { sheet: sh, range: "B2" });
  assert.deepEqual(track([{ sheet: sh, axis: "rows", at: 1, count: -1 }], { sheet: sh, range: "B2" }), { gone: "its row was deleted" });
  assert.deepEqual(track([{ sheet: sh, axis: "cols", at: 0, count: 2 }], { sheet: sh, range: "B2:C4" }), { sheet: sh, range: "D2:E4" });
  assert.deepEqual(track([{ sheet: sh, axis: "rows", at: 1, count: -3 }], { sheet: sh, range: "B2:B4" }), { gone: "its rows were deleted" });
  // rows 2..5 sorted: the one at row 2 (index 1) went to the end
  assert.deepEqual(track([{ sheet: sh, at: 1, count: 4, c1: 0, c2: 2, order: [1, 2, 3, 0] }], { sheet: sh, range: "B2" }), { sheet: sh, range: "B5" });
  assert.deepEqual(track([{ sheet: sh, at: 1, count: 4, c1: 0, c2: 2, order: [1, 2, 3, 0] }], { sheet: sh, range: "A2:C2" }), { sheet: sh, range: "A5:C5" });
  assert.deepEqual(track([{ sheet: sh, at: 1, count: 4, c1: 0, c2: 2, order: [1, 2, 3, 0] }], { sheet: sh, range: "B2:B5" }), { sheet: sh, range: "B2:B5" });
  // a sort of other columns leaves the cell where it is
  assert.deepEqual(track([{ sheet: sh, at: 1, count: 4, c1: 3, c2: 4, order: [1, 2, 3, 0] }], { sheet: sh, range: "B2" }), { sheet: sh, range: "B2" });
});
