// A copy carries the cells it was made from (values, formulas, formats): pasted after Back to current from an older
// version, after the tab changed or lost rows, or in another window, it puts down what was copied, not what the
// sheet has in that place now.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, until, sleep, $ } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

let p;
after(async () => { await p?.stop(); setTimeout(() => process.exit(), 50); });
const OLD = [[59, "=D1*2"], [36, "=D2*2"], [4, "=D3*2"], [41, "=D4*2"], [66, "=D5*2"]];
// copy and paste events with a clipboard of their own
const board = {};
const fire = (type, data = board) => document._listeners?.get(type)?.forEach((fn) => fn({ preventDefault() {}, clipboardData: { setData: (t, v) => { data[t] = v; }, getData: (t) => data[t] || "" } }));
// the fake DOM reads HTML through innerHTML; a table's rows and cells as a browser gives them
globalThis.DOMParser ??= class { parseFromString(html) { const d = document.createElement("div"); d.innerHTML = html; return { querySelector: (q) => { const t = d.querySelector(q); if (t) { const trs = t.querySelectorAll("tr"); t.rows = [...trs].map((tr) => Object.assign(tr, { cells: [...tr.querySelectorAll("td")] })); } return t; } }; } };
const settle = async () => { await sleep(30); await hooks.X.settled?.(); };

test("copied in an older version, pasted after Back to current: the old numbers and formulas, moved, also on the server", async () => {
  p = await openSheet([{ op: "cells.set", at: "D1", values: OLD }, { op: "cells.format", range: "D1:D5", fmt: "0.00" }]);
  const { X } = hooks, G = X.G;
  document.activeElement = $(".sx-sink");
  const old = JSON.parse(JSON.stringify({ book: G.model.book, sheets: G.model.sheets }));
  X.apply([{ op: "cells.set", sheet: "s1", at: "D1", values: [[1], [2], [3], [4], [5]] }]);
  await settle();
  await X.showVersion({ id: "v1", at: Date.now() - 60000, author: "You" }, old);
  X.setSel(0, 3); X.setSel(4, 4, { extend: true });
  fire("copy");
  assert.match(board["text/plain"], /^59\.00\t118\n36\.00/);
  X.closeVersion();
  assert.equal(G.model.sheets.s1.cells.D1.v, 1);
  X.setSel(0, 7);
  fire("paste");
  await settle();
  const S = G.model.sheets.s1;
  assert.deepEqual([S.cells.H1.v, S.cells.H5.v, S.cells.H1.fmt, S.cells.I1.f, S.cells.I5.f], [59, 66, "0.00", "=H1*2", "=H5*2"]);
  assert.equal(G.engine.value("s1", 4, 8), 132);
  const c = await p.cells();
  assert.deepEqual([c.H1, c.H2, c.H3, c.H4, c.H5, c.I3], [59, 36, 4, 41, 66, "=H3*2"]);
  // one undo takes the paste back
  X.undo();
  await settle();
  assert.equal(G.model.sheets.s1.cells.H1, undefined);
  // pasted over the same cells in today's sheet: the old numbers there, on the page, the server and after a reload
  X.setSel(0, 3);
  fire("paste");
  await settle();
  const D = () => [1, 2, 3, 4, 5].map((r) => G.model.sheets.s1.cells["D" + r].v);
  assert.deepEqual(D(), [59, 36, 4, 41, 66]);
  assert.equal(G.engine.value("s1", 2, 4), 8);
  const d = await p.cells();
  assert.deepEqual([d.D1, d.D2, d.D3, d.D4, d.D5, d.E3], [59, 36, 4, 41, 66, "=D3*2"]);
  await X.refetch();
  assert.deepEqual(D(), [59, 36, 4, 41, 66]);
});

test("copied, then the tab lost a row of it: the paste is what was copied (from the clipboard, as the copy here went with the row); in another window the same", async () => {
  const { X } = hooks, G = X.G;
  X.apply([{ op: "cells.set", sheet: "s1", at: "D1", values: [[1], [2], [3], [4], [5]] }]);
  await settle();
  X.setSel(0, 3); X.setSel(4, 4, { extend: true });       // D1:E5 holds 1 to 5
  fire("copy");
  X.apply([{ op: "rows.delete", sheet: "s1", at: 1, count: 1 }]);
  await settle();
  X.setSel(9, 0);
  fire("paste");
  await settle();
  let S = G.model.sheets.s1;
  assert.deepEqual([S.cells.A10.v, S.cells.A14.v, S.cells.B10.f, S.cells.B14.f], [1, 5, "=A10*2", "=A14*2"]);
  // another window: no copy of its own there, only the clipboard (the text no longer matches this page's)
  const other = { "text/plain": board["text/plain"] + "\n", "text/html": board["text/html"] };
  X.setSel(19, 0);
  fire("paste", other);
  await settle();
  S = G.model.sheets.s1;
  assert.deepEqual([S.cells.A20.v, S.cells.A24.v, S.cells.A20.fmt, S.cells.B20.f, S.cells.B24.f], [1, 5, "0.00", "=A20*2", "=A24*2"]);
  const c = await p.cells();
  assert.deepEqual([c.A10, c.B14, c.A24, c.B20], [1, "=A14*2", 5, "=A20*2"]);
});

test("a table copied from a doc (no marks of a sheet's copy) is pasted as its words, row by row", async () => {
  const { X } = hooks, G = X.G;
  const html = "<p>Above</p><table><tbody><tr><td>Job</td><td>Price</td></tr><tr><td>Puncture</td><td>6</td></tr><tr><td>Brake pads</td><td>12</td></tr></tbody></table><p>Below</p>";
  X.setSel(29, 0);
  fire("paste", { "text/html": html, "text/plain": "Above\n| Job | Price |\n| --- | --- |\n| Puncture | 6 |\n| Brake pads | 12 |\nBelow" });
  await settle();
  const S = G.model.sheets.s1;
  assert.deepEqual([S.cells.A30.v, S.cells.B30.v, S.cells.A31.v, S.cells.B31.v, S.cells.A32.v, S.cells.B32.v], ["Job", "Price", "Puncture", 6, "Brake pads", 12]);
});

// Tables from elsewhere carry none of a sheet's own marks (data-or-c, data-or-r, data-or-x): their words go down as
// they are, whatever else their HTML holds. (Made up, in the form each one writes it.)
const pasteAt = async (r, html, text = "") => {
  const { X } = hooks;
  X.setSel(r, 0);
  fire("paste", { "text/html": html, "text/plain": text });
  await settle();
  return hooks.X.G.model.sheets.s1;
};
const at = (S, ...names) => names.map((n) => S.cells[n]?.v ?? null);

test("a table copied from Google Sheets (style, colgroup, its own data attributes) is pasted as its words", async () => {
  const html = '<meta charset="utf-8"><google-sheets-html-origin><style type="text/css"><!--td {border: 1px solid #cccccc;}br {mso-data-placement:same-cell;}--></style><table xmlns="http://www.w3.org/1999/xhtml" cellspacing="0" cellpadding="0" dir="ltr" border="1" style="table-layout:fixed;font-size:10pt;font-family:Arial;width:0px;border-collapse:collapse;border:none" data-sheets-root="1"><colgroup><col width="100"/><col width="100"/></colgroup><tbody><tr style="height:21px;"><td style="overflow:hidden;padding:2px 3px 2px 3px;vertical-align:bottom;" data-sheets-value="{&quot;1&quot;:2,&quot;2&quot;:&quot;Shop&quot;}">Shop</td><td style="overflow:hidden;padding:2px 3px 2px 3px;vertical-align:bottom;" data-sheets-value="{&quot;1&quot;:2,&quot;2&quot;:&quot;Sales&quot;}">Sales</td></tr><tr style="height:21px;"><td style="overflow:hidden;padding:2px 3px 2px 3px;vertical-align:bottom;">North</td><td style="overflow:hidden;padding:2px 3px 2px 3px;vertical-align:bottom;text-align:right;" data-sheets-value="{&quot;1&quot;:3,&quot;3&quot;:120}">120</td></tr><tr style="height:21px;"><td style="overflow:hidden;padding:2px 3px 2px 3px;vertical-align:bottom;">South</td><td style="overflow:hidden;padding:2px 3px 2px 3px;vertical-align:bottom;text-align:right;" data-sheets-value="{&quot;1&quot;:3,&quot;3&quot;:95}">95</td></tr></tbody></table></google-sheets-html-origin>';
  const S = await pasteAt(49, html, "Shop\tSales\nNorth\t120\nSouth\t95");
  assert.deepEqual(at(S, "A50", "B50", "A51", "B51", "A52", "B52"), ["Shop", "Sales", "North", 120, "South", 95]);
});

test("a table copied from Excel (its own head, styles, col and StartFragment) is pasted as its words", async () => {
  const html = "<html xmlns:o=\"urn:schemas-microsoft-com:office:office\" xmlns:x=\"urn:schemas-microsoft-com:office:excel\" xmlns=\"http://www.w3.org/TR/REC-html40\"><head><meta http-equiv=Content-Type content=\"text/html; charset=utf-8\"><meta name=ProgId content=Excel.Sheet><style><!--table {mso-displayed-decimal-separator:\"\\.\";} .xl65 {mso-number-format:\"0\\.00\";}--></style></head><body link=\"#0563C1\" vlink=\"#954F72\"><table border=0 cellpadding=0 cellspacing=0 width=128 style='border-collapse:collapse;width:96pt'><!--StartFragment--><col width=64 span=2 style='width:48pt'><tr height=20 style='height:15.0pt'><td height=20 width=64 style='height:15.0pt;width:48pt'>Item</td><td width=64 style='width:48pt'>Cost</td></tr><tr height=20 style='height:15.0pt'><td height=20 style='height:15.0pt'>Chain</td><td class=xl65 align=right>14.00</td></tr><tr height=20 style='height:15.0pt'><td height=20 style='height:15.0pt'>Cable</td><td class=xl65 align=right>8.50</td></tr><!--EndFragment--></table></body></html>";
  const S = await pasteAt(59, html, "Item\tCost\nChain\t14.00\nCable\t8.50");
  assert.deepEqual(at(S, "A60", "B60", "A61", "A62", "B62"), ["Item", "Cost", "Chain", "Cable", 8.5]);
  assert.equal(Number(S.cells.B61.v), 14);
});

test("a web page's table with a merged cell is pasted as its words, the merged one in its first cell", async () => {
  const html = '<table class="results"><thead><tr><td colspan="2">Club results</td></tr></thead><tbody><tr><td>Ann</td><td>12</td></tr><tr><td>Ben</td><td>9</td></tr></tbody></table>';
  const S = await pasteAt(69, html, "Club results\nAnn\t12\nBen\t9");
  assert.deepEqual(at(S, "A70", "A71", "B71", "A72", "B72"), ["Club results", "Ann", 12, "Ben", 9]);
});

test("a table of one row from elsewhere is its own words, not the sheet's first row", async () => {
  const { X } = hooks;
  X.apply([{ op: "cells.set", sheet: "s1", at: "A1", values: [["Not this", 1]] }]);
  await settle();
  const S = await pasteAt(79, "<table><tr><td>Total</td><td>99</td></tr></table>", "Total\t99");
  assert.deepEqual(at(S, "A80", "B80"), ["Total", 99]);
});
