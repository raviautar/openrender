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
  X.showVersion({ id: "v1", at: Date.now() - 60000, author: "You" }, old);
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
