// A file brought into an open sheet is one step to take back, and to put in again: its tabs with their charts, rules and
// names, the empty tab it took the place of, the tab it filled.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, $, until, click } from "./sheet-page.mjs";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { xlsx } from "../lib/xlsx.mjs";

after(() => setTimeout(() => process.exit(), 50));       // the page's own clocks

const said = () => [...document.querySelectorAll(".toast")].map((t) => t.textContent);
// the file picker: the input the page makes, with a file in it
function bring(name, buf) {
  const make = document.createElement.bind(document);
  let input = null;
  document.createElement = (t) => { const el = make(t); if (t === "input") { input = el; el.click = () => {}; } return el; };
  const b = $(`[data-s="${/xlsx$/.test(name) ? "xlsx" : "csv"}"]`);
  try { $(".sx-strip")._listeners.get("click").forEach((fn) => fn({ target: b })); } finally { document.createElement = make; }
  input.files = [{ name, size: buf.length, arrayBuffer: async () => buf }];
  input._listeners.get("change").forEach((fn) => fn({}));
}
const press = (words) => { const b = [...document.querySelectorAll(".toast button")].reverse().find((x) => x.textContent === words); assert.ok(b, `a button ${words} in ${said()}`); b._listeners.get("click").forEach((fn) => fn({ stopPropagation() {}, preventDefault() {} })); };
// two tabs that read each other, a chart, a rule and a name
function budget() {
  const m = { book: emptyBook("Summary"), sheets: { s1: emptySheet() } };
  m.book.sheets[0].name = "Summary";
  applySheetOps(m, [
    { op: "sheet.add", name: "Data", id: "s2" },
    { op: "cells.set", sheet: "Data", at: "A1", values: [["Shop", "Sales"], ["Delft", 120], ["Gouda", 80], ["Total", "=SUM(B2:B3)+Summary!C1"]] },
    { op: "cells.set", sheet: "Summary", at: "A1", values: [["Sales", "=Data!B4", 5], ["Average", "=AVERAGE(Data!B2:B3)"]] },
    { op: "chart.add", sheet: "Data", type: "bar", title: "Sales", range: "A1:B3" },
    { op: "cf.add", sheet: "Data", range: "B2:B3", rule: { kind: "gt", value: 100 }, style: { fill: "#ddffdd" } },
    { op: "name.set", name: "sales", ref: "Data!B2:B3" },
  ]);
  const engine = createEngine(m);
  return xlsx(m, { value: engine.value, engine, left: [] });
}
const held = async (p) => { const d = await p.model(); return { book: d.book, sheets: d.sheets }; };

function overview(names, crossed) {
  const m = { book: emptyBook(names[0]), sheets: { s1: emptySheet() } };
  m.book.sheets[0].name = names[0];
  applySheetOps(m, [
    { op: "sheet.add", name: names[1], id: "s2" },
    { op: "cells.set", sheet: "Data", at: "A1", values: [["Shop", "Sales"], ["Delft", 120], ["Gouda", 80]] },
    { op: "cells.set", sheet: "Overview", at: "A1", values: [["Total", "=SUM(Data!B2:B3)"]] },
    { op: "chart.add", sheet: "Overview", type: "bar", title: "Sales", range: "Data!A1:B3" },
    ...(crossed ? [{ op: "chart.add", sheet: "Data", type: "bar", title: "Total", range: "Overview!A1:B1" }] : []),
  ]);
  const engine = createEngine(m);
  return xlsx(m, { value: engine.value, engine, left: [] });
}
test("a file's overview tab with a chart over its data tab: one Undo takes both out whichever comes first, Redo puts them back with the chart", async () => {
  for (const [names, crossed] of [[["Data", "Overview"], false], [["Overview", "Data"], false], [["Data", "Overview"], true]]) {
    const p = await openSheet([{ op: "cells.set", at: "A1", values: [["mine", 5]] }]), before = await held(p);
    bring("overview.xlsx", overview(names, crossed));
    await until(async () => (await held(p)).book.sheets.length === 3);
    await until(() => said().some((t) => t.startsWith("Imported 2 tabs")));
    const full = await held(p);
    press("Undo");
    await until(async () => (await held(p)).book.sheets.length === 1 || said().some((t) => /Can.t undo/.test(t)));
    assert.deepEqual(await held(p), before, `${names}: ${said().at(-1)}`);
    p.page.history.redo();
    await until(async () => (await held(p)).book.sheets.length === 3);
    assert.deepEqual(await held(p), full, `${names}, again`);
    await p.stop();
    for (const t of document.querySelectorAll(".toast")) t.remove();
  }
});

test("an Excel file into a sheet with work in it: one Undo takes its tabs, chart, rule and name out, Redo puts them back", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["mine", "=Data!B4"]] }]);
  const before = await held(p);
  bring("budget.xlsx", budget());
  await until(() => said().some((t) => t.startsWith("Imported 2 tabs")));
  const full = await held(p);
  assert.deepEqual(full.book.sheets.map((s) => s.name), ["Sheet1", "Summary", "Data"]);
  const data = full.sheets[full.book.sheets[2].id];
  assert.equal(data.charts.length, 1);
  assert.equal(data.cf.length, 1);
  assert.ok(full.book.names.sales);
  press("Undo");
  await until(async () => (await held(p)).book.sheets.length === 1);
  assert.deepEqual(await held(p), before);
  p.page.history.redo();
  await until(async () => (await held(p)).book.names.sales);
  assert.deepEqual(await held(p), full);
  await p.stop();
});

test("into a new sheet: the empty tab comes back under its own name, also when the file has a tab of that name", async () => {
  const p = await openSheet([]);
  const before = await held(p), m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  m.book.sheets[0].name = before.book.sheets[0].name;
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Tea", 3], ["Milk", 2]] }]);
  bring("list.xlsx", xlsx(m));
  await until(() => said().some((t) => t.startsWith("Imported 1 tab")));
  const full = await held(p);
  press("Undo");
  await until(async () => !Object.keys(Object.values((await held(p)).sheets)[0].cells).length);
  assert.deepEqual(await held(p), before);
  p.page.history.redo();
  await until(async () => Object.keys(Object.values((await held(p)).sheets)[0].cells).length === 4);
  assert.deepEqual(await held(p), full);
  await p.stop();
});

test("a CSV that fills the empty tab: Undo empties it, in the language it had; as a tab of its own it goes", async () => {
  const p = await openSheet([]);
  const before = await held(p), csv = Buffer.from("Shop;Amount\nDelft;€ 1.234,50\nGouda;€ 980,25\n");
  bring("expenses.csv", csv);
  await until(() => said().some((t) => t.startsWith("Imported 3 rows")));
  const full = await held(p);
  assert.equal(full.book.locale, "nl-NL");
  press("Undo");
  await until(async () => (await held(p)).book.locale === before.book.locale);
  assert.deepEqual(await held(p), before);
  p.page.history.redo();
  await until(async () => (await held(p)).book.locale === "nl-NL");
  assert.deepEqual(await held(p), full);
  bring("more.csv", csv);
  // (the same rows: they are in the list already, and a tab of their own is one of the answers)
  await until(() => $("dialog.sx-add"));
  const own = $('dialog.sx-add [value="tab"]'); assert.equal(own.textContent, "New tab here"); click(own);
  await until(async () => (await held(p)).book.sheets.length === 2 && said().some((t) => t.startsWith("Imported 3 rows")));
  press("Undo");
  await until(async () => (await held(p)).book.sheets.length === 1);
  assert.deepEqual(await held(p), full);
  await p.stop();
});

test("someone wrote in a tab that came in: Undo says so and takes nothing out", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["mine"]] }]);
  bring("budget.xlsx", budget());
  await until(() => said().some((t) => t.startsWith("Imported 2 tabs")));
  const { hear } = await p.agent([{ op: "cells.set", sheet: "Data", at: "B2", values: [[121]] }]);
  hear();
  await new Promise((r) => setTimeout(r, 400));
  press("Undo");
  await until(() => said().some((t) => /undo that/.test(t)));
  const now = await held(p);
  assert.equal(now.book.sheets.length, 3);
  assert.equal(now.sheets[now.book.sheets[2].id].cells.B2.v, 121);
  await p.stop();
});
