// A sheet on a design system (lib/ds.mjs sheetLook, viewer/sheet-system.js): its colours, font and charts; a cell keeps
// a plain #hex and shows what the system has by now, on the page and in a file that goes out.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { makeWindow } from "./fake-dom.mjs";
import { unzip } from "../lib/zip.mjs";
import { inSystem } from "../lib/sheets.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());
const real = globalThis.fetch;
const call = async (method, p, body) => {
  const r = await real(S.url + p, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  assert.ok(r.ok, `${method} ${p}: ${JSON.stringify(j).slice(0, 300)}`);
  return j;
};
const T = (tide = "#0F7173", name = "tide", more = {}) => ({ color: { themes: [{ id: "light", name: "Light" }, { id: "dark", name: "Dark" }], tokens: [
  { name: "sand", value: { light: "#f6f1e7", dark: "#0d1f25" }, usage: "Page ground" }, { name: "ink", value: { light: "#16262b", dark: "#eaf3f2" }, usage: "Body copy" }, { name, value: { light: tide, dark: "#4fb3b0" }, usage: "The primary colour", ...more }] },
type: { families: { text: "Georgia, serif" }, groups: [{ name: "Text", family: "text", styles: [{ name: "body", fontSize: 16, lineHeight: 1.5, fontWeight: 400 }] }] } });
const write = (id, tokens) => call("POST", `/api/artifacts/${id}/ds/files`, { files: { "tokens.json": JSON.stringify(tokens) } });
const lookOf = async (id) => (await call("GET", `/api/artifacts/${id}/system`)).sheet;

async function made() {
  const sys = await call("POST", "/api/artifacts", { type: "design-system", title: "Harbour" });
  await write(sys.id, T());
  const sheet = await call("POST", "/api/artifacts", { type: "sheet", title: "Passengers", designSystem: sys.id });
  assert.equal(sheet.designSystem, sys.id);
  await call("POST", `/api/artifacts/${sheet.id}/sheet/ops`, { ops: [
    { op: "cells.set", at: "A1", values: [["Route", "Passengers"], ["Skerry", 41200], ["Holm", 28600]] },
    { op: "cells.format", range: "A1:B1", style: { fill: "#0f7173", color: "#ffffff" } },
    { op: "chart.add", type: "bar", range: "A1:B3", at: "D2" },
  ] });
  return { sys: sys.id, sheet: sheet.id };
}
const xlsx = async (id) => { const r = await real(`${S.url}/api/artifacts/${id}/sheet/export?format=xlsx`); assert.equal(r.status, 200); const f = unzip(Buffer.from(await r.arrayBuffer())); return (p) => f[p].toString("utf8"); };

test("a sheet takes the system's colours, font and charts; its cells follow a colour that changes, and back; the cell keeps its hex", async () => {
  const { sys, sheet } = await made();
  let look = await lookOf(sheet);
  assert.deepEqual(look.colors, [{ name: "sand", value: "#f6f1e7" }, { name: "ink", value: "#16262b" }, { name: "tide", value: "#0f7173" }]);
  assert.match(look.font, /^Georgia/);
  assert.equal(look.charts[0], "#0f7173");
  assert.deepEqual(look.follow, {});
  let file = await xlsx(sheet);
  assert.match(file("xl/styles.xml"), /fgColor rgb="FF0F7173"/);
  assert.match(file("xl/styles.xml"), /<name val="Georgia"\/>/);
  assert.match(file("xl/charts/chart1.xml"), /0F7173/i);

  await write(sys, T("#7A1F5C"));
  look = await lookOf(sheet);
  assert.deepEqual(look.follow, { "#0f7173": "#7a1f5c" });
  assert.equal(look.charts[0], "#7a1f5c");
  file = await xlsx(sheet);
  assert.match(file("xl/styles.xml"), /fgColor rgb="FF7A1F5C"/);
  assert.doesNotMatch(file("xl/styles.xml"), /0F7173/i);
  const kept = fs.readdirSync(path.join(S.dataDir, "artifacts", sheet, "project", "sheets")).map((f) => fs.readFileSync(path.join(S.dataDir, "artifacts", sheet, "project", "sheets", f), "utf8")).join("");
  assert.match(kept, /#0f7173/, "what is kept is the colour as it was picked");
  // renamed, and changed once more
  await write(sys, T("#1B5E20", "sea", { renamedFrom: ["tide"] }));
  assert.deepEqual((await lookOf(sheet)).follow, { "#0f7173": "#1b5e20", "#7a1f5c": "#1b5e20" });
  // and back to the first (Undo on the system's page): the cell's own colour is the system's again
  await write(sys, T());
  assert.equal((await lookOf(sheet)).follow["#0f7173"], undefined);
  assert.equal((await lookOf(sheet)).follow["#1b5e20"], undefined, "a name that is gone: that colour stays as it is");
  // a colour of the person's own never changes
  await call("PATCH", `/api/artifacts/${sheet}`, { designSystem: null });
  assert.equal(await lookOf(sheet), undefined);
  assert.match((await xlsx(sheet))("xl/styles.xml"), /<name val="Calibri"\/>/);
});

test("a workbook as the system has it: cells, columns, rules and charts; without a system, the very same", () => {
  const model = { book: {}, sheets: { s1: { cells: { A1: { v: 1, s: { fill: "#0F7173", b: 1 } }, A2: { v: 2, s: { color: "#222222" } } }, cols: { B: { w: 90, look: { s: { fill: "#0f7173" } } } }, cf: [{ id: "c1", range: "A1:A2", rule: { kind: "gt", value: 1, fill: "#0f7173" } }], charts: [{ id: "x", type: "bar" }] } } };
  assert.equal(inSystem(model, null), model);
  const before = structuredClone(model), out = inSystem(model, { follow: { "#0f7173": "#7a1f5c" }, charts: ["#7a1f5c"] }).sheets.s1;
  assert.deepEqual(model, before, "the open workbook itself is left as it is");
  assert.deepEqual([out.cells.A1.s, out.cells.A2.s, out.cols.B.look.s.fill, out.cf[0].rule.fill, out.charts[0].colours], [{ fill: "#7a1f5c", b: 1 }, { color: "#222222" }, "#7a1f5c", "#7a1f5c", ["#7a1f5c"]]);
});

test("on the page: a colour of the system's shows as it is by now, and its colours come first in the menus", async () => {
  const { document } = makeWindow();
  for (const [k, value] of Object.entries({ document, window: globalThis, location: { search: "", pathname: "/a/x", origin: "http://x", href: "http://x/a/x" }, navigator: { platform: "MacIntel", userAgent: "node" }, localStorage: { getItem: () => null, setItem() {} }, matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} })) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  const { sheetSystem } = await import("../viewer/sheet-system.js");
  let drawn = 0;
  const s = sheetSystem({ redraw: () => drawn++ });
  assert.deepEqual([s.hue("#0F7173"), s.hue(undefined), s.swatches("fill", null), s.charts], ["#0F7173", undefined, "", null]);
  assert.match(s.font, /Public Sans/);
  s.set({ title: "Harbour", colors: [{ name: "sand", value: "#f6f1e7" }, { name: "tide", value: "#7a1f5c" }], font: "Georgia, serif", charts: ["#7a1f5c"], follow: { "#0f7173": "#7a1f5c" } });
  assert.ok(drawn);
  assert.deepEqual([s.hue("#0F7173"), s.hue("#123456"), s.font], ["#7a1f5c", "#123456", "Georgia, serif"]);
  const html = s.swatches("fill", "#0f7173");
  assert.deepEqual([...html.matchAll(/class="cc( on)?" data-c="([^"]+)" aria-label="([^"]+)"/g)].map((m) => [!!m[1], m[2], m[3]]), [[false, "#f6f1e7", "sand"], [true, "#7a1f5c", "tide"]]);
  s.set(null);
  assert.equal(s.hue("#0F7173"), "#0F7173");
});
