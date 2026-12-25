// A range that fills from a web address or a file, on the page (viewer/sheet-source.js on the fake DOM, a real server and
// a feed of its own): what it asks before it writes over something, its undo after others' edits, and what is said.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { openSheet, sleep, until, net, $ } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

after(() => setTimeout(() => process.exit(), 50));

let csv = "Name,Amount\nAnn,12\nBo,13\n";
const feed = http.createServer((q, r) => { r.writeHead(200, { "content-type": "text/csv" }); r.end(csv); });
await new Promise((ok) => feed.listen(0, "127.0.0.1", ok));
feed.unref();
const url = `http://127.0.0.1:${feed.address().port}/people.csv`;
process.env.OPENRENDER_DATA_HOSTS = `127.0.0.1:${feed.address().port}`;

const dialog = () => document.querySelector("dialog.oa-dialog");
const El = document.createElement("div").constructor;
Object.assign(El.prototype, { showModal() {}, close() { for (const fn of this._listeners?.get("close") || []) fn({}); } });
// Says yes or no to the question on the screen; gives what it says.
async function answer(yes) {
  await until(dialog);
  const d = dialog(), says = d.textContent.replace(/\s+/g, " "), button = { value: yes ? "yes" : "no" };
  for (const fn of d._listeners.get("click")) fn({ target: { closest: () => button } });
  return says;
}
const saved = () => sleep(300);
const val = (a) => hooks.X.G.model.sheets.s1.cells[a]?.v ?? null;

test("fill, refresh, the question before cells are written over, and undo after someone else's edit", async () => {
  const p = await openSheet([{ op: "cells.set", at: "E9", values: [["far"]] }]);
  const X = hooks.X, src = () => X.G.sheet().sources || [];
  csv = "Name,Amount\nAnn,12\nBo,13\n";
  const r = await X.sources.fill({ url, at: { r: 1, c: 1 } });
  assert.equal(r.range, "B2:C4");
  assert.deepEqual([val("B2"), val("B3"), val("C4")], ["Name", "Ann", 13]);
  await saved(p);
  assert.equal((await p.cells()).C4, 13);
  assert.equal(X.sources.items(2, 1)[0].label, `From 127.0.0.1:${feed.address().port}`);
  assert.equal(X.sources.items(0, 0)[0].label, "Fill from the web or a file");
  assert.equal(document.querySelectorAll(".sx-tbtn[data-s]").length, 1);

  // someone types under it: a longer answer puts rows in for its new ones, and what was typed goes down with its row
  await (await p.agent([{ op: "cells.set", at: "B5", values: [["total", 25]] }])).hear();
  await until(() => val("B5") === "total");
  csv = "Name,Amount\nAnn,12\nBo,13\nCy,14\nDi,15\n";
  const go = X.sources.refresh(src()[0].id);
  assert.equal((await go).range, "B2:C6");
  assert.equal(document.querySelector("dialog.oa-dialog"), null);
  assert.deepEqual([val("B5"), val("B6"), val("B7"), val("C7")], ["Cy", "Di", "total", 25]);
  await saved(p);

  // rows put in above by someone else, then undo here: the total is back, three rows further down
  await (await p.agent([{ op: "rows.insert", at: 1, count: 3 }])).hear();
  await until(() => src()[0].range === "B5:C9");
  X.undo();
  assert.deepEqual([val("B8"), val("C8"), val("B9"), src()[0].range], ["total", 25, null, "B5:C7"]);
  X.redo();
  assert.deepEqual([val("B8"), val("B9"), src()[0].range], ["Cy", "Di", "B5:C9"]);
  await saved(p);
  const c = await p.cells();
  assert.deepEqual([c.B8, c.B9, c.B10, c.E14], ["Cy", "Di", "total", "far"]);      // (far: two rows went in over it, and three)
  await p.stop();
});

test("what someone types under it while the address is read goes down for the new rows; columns put in inside are asked about; a range that went is said", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["x"]] }]);
  const X = hooks.X;
  csv = "Name,Amount\nAnn,12\n";
  const { id } = await X.sources.fill({ url, at: { r: 1, c: 1 } });
  await saved(p);
  csv = "Name,Amount\nAnn,12\nBo,13\n";
  let open;
  const held = new Promise((ok) => { open = ok; });
  net.gate = async (u, o, go) => { if (u.includes("/pull")) await held; return go(); };
  let go = X.sources.refresh(id);
  X.apply([{ op: "cells.set", at: "C4", values: [["typed"]] }]);
  open();
  assert.equal((await go).range, "B2:C4");
  assert.deepEqual([val("B4"), val("C5")], ["Bo", "typed"]);
  X.apply([{ op: "cols.insert", at: "C", count: 1 }]);
  go = X.sources.refresh(id);
  assert.match(await answer(false), /Rows or columns were added inside B2:D4/);
  await go;
  const late = new Promise((ok) => { open = ok; });
  net.gate = async (u, o, g) => { if (u.includes("/pull")) await late; return g(); };
  go = X.sources.refresh(id);
  X.apply([{ op: "rows.delete", at: 2, count: 3 }]);
  open();
  assert.equal(await go, null);
  net.gate = null;
  assert.match(document.body.textContent, /the range is gone/);
  await p.stop();
});

test("a file fills too; what can't be read changes nothing; a formula in it stays text", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["x"]] }]);
  const X = hooks.X, before = JSON.stringify(X.G.model);
  for (const [name, text] of [["a.json", "{"], ["a.xlsx", "PK"], ["a.csv", ""]]) assert.equal(await X.sources.fill({ file: new File([text], name), at: { r: 2, c: 0 } }), null);
  assert.equal(await X.sources.fill({ url: "http://10.0.0.1/x.csv", at: { r: 2, c: 0 } }), null);
  assert.equal(JSON.stringify(X.G.model), before);
  const r = await X.sources.fill({ file: new File(["n,f\n1,=A1\n"], "people.csv"), at: { r: 2, c: 0 } });
  assert.equal(r.range, "A3:B4");
  assert.equal(val("B4"), "=A1");
  assert.equal(X.sources.items(3, 0)[0].label, "From people.csv");
  // a file this browser can't read again by itself: no times to choose, as none would do anything
  assert.deepEqual(X.sources.items(3, 0)[0].items.filter((x) => x.label).map((x) => x.label), ["Refresh now", "Pick another file", "Stop filling it"]);
  X.undo();
  assert.deepEqual([val("A3"), X.G.sheet().sources.length], [null, 0]);
  await p.stop();
});

test("a file saved as Excel saves plain CSV, or as Unicode text: its letters are the ones it was saved with", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["x"]] }]);
  const X = hooks.X, text = "Name,City\nZo\u00eb,K\u00f6ln\n\u20ac 5,\u201cM\u00e1laga\u201d\n";
  const windows = Buffer.from(text.replace("\u20ac", "\x80").replace("\u201c", "\x93").replace("\u201d", "\x94"), "latin1"), wide = Buffer.from("\ufeff" + text.replaceAll(",", "\t"), "utf16le");
  for (const [name, bytes] of [["shops.csv", windows], ["shops.tsv", wide]]) {
    await X.sources.fill({ file: new File([bytes], name), at: { r: 2, c: 0 } });
    assert.deepEqual(["A4", "B4", "B5"].map(val), ["Zo\u00eb", "K\u00f6ln", "\u201cM\u00e1laga\u201d"], name);
    X.undo();
  }
  await p.stop();
});

test("someone gives it another address while the old one is read: what came is not put in", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["x"]] }]);
  const X = hooks.X;
  csv = "Name,Amount\nAnn,12\n";
  const { id } = await X.sources.fill({ url, at: { r: 1, c: 1 } });
  await saved(p);
  csv = "Name,Amount\nBo,13\n";
  let open;
  const held = new Promise((ok) => { open = ok; });
  net.gate = async (u, o, go) => { if (u.includes("/pull")) await held; return go(); };
  const go = X.sources.refresh(id);
  X.apply([{ op: "source.update", source: id, url: url + "?other" }]);
  open();
  assert.equal(await go, null);
  net.gate = null;
  assert.equal(val("B3"), "Ann");
  assert.match(document.body.textContent, /somewhere else by now/);
  await p.stop();
});
