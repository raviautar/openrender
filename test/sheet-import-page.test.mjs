// The sheet page after Import from Excel: the first new tab is open, and what the file held that didn't come in is said.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, $, until } from "./sheet-page.mjs";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { xlsx } from "../lib/xlsx.mjs";
import { zip, unzip } from "../lib/zip.mjs";

after(() => setTimeout(() => process.exit(), 50));       // the page's own clocks

test("an import says when not all of the file came in, and lists what", async () => {
  const p = await openSheet([{ op: "sheet.add", name: "Two" }]);
  const m = { book: emptyBook("Plan"), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Tea", 3]] }]);
  const files = unzip(xlsx(m)), at = "xl/worksheets/sheet1.xml";
  files[at] = files[at].toString().replace("</sheetData>", '</sheetData><sheetProtection sheet="1"/>');
  const buf = zip(Object.entries(files).map(([name, data]) => ({ name, data })));
  // the file picker: the input the page makes, with a file in it
  const make = document.createElement.bind(document);
  let input = null;
  document.createElement = (t) => { const el = make(t); if (t === "input") { input = el; el.click = () => {}; } return el; };
  const b = $('[data-s="xlsx"]');
  try { $(".sx-strip")._listeners.get("click").forEach((fn) => fn({ target: b })); } finally { document.createElement = make; }
  assert.ok(input);
  input.files = [{ name: "plan.xlsx", arrayBuffer: async () => buf }];
  input._listeners.get("change").forEach((fn) => fn({}));
  const said = () => document.body.textContent;
  await until(() => said().includes("Imported 1 tab, but not all of it"));
  Object.getPrototypeOf(document.body).showModal ||= () => {};
  [...document.querySelectorAll("button")].find((x) => x.textContent === "See what")._listeners.get("click").forEach((fn) => fn({ stopPropagation() {}, preventDefault() {} }));
  await until(() => said().includes("The protection on"));
  assert.match(said(), /The protection on “Plan”: anyone can change its cells here\./);
  await p.stop();
});
