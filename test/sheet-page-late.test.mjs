// What a person is in the middle of on the sheet page while others move its rows: a cell being typed in, a menu, a question, a
// search, an address being read. And rows a filter hides, which nothing done to the rows around them touches.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, sleep, until, net, $ } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

after(() => setTimeout(() => process.exit(), 50));

const FULL_R = 1048575, FULL_C = 16383;
const El = document.createElement("div").constructor;
Object.assign(El.prototype, { showModal() {}, close() { for (const fn of this._listeners?.get("close") || []) fn({}); } });
const dialog = () => document.querySelector("dialog.oa-dialog");
const answer = async (value = "yes") => { const d = await until(dialog).then(dialog); for (const fn of d._listeners.get("click")) fn({ target: { closest: (q) => (/button/.test(q) ? { value } : null) } }); await sleep(0); };
const click = (el) => el.dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {} });
const menuRow = (re) => [...document.querySelectorAll(".menu button")].find((b) => re.test(b.textContent.trim()));
const pick = (re) => { const b = menuRow(re); assert.ok(b, `no ${re} in the menu`); click(b); };
const key = (k, x = {}) => $(".sx-sink")._listeners.get("keydown").forEach((fn) => fn({ key: k, preventDefault() {}, stopPropagation() {}, ...x }));
const says = () => [...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" | ");
const ROWS = [["Name", "Status", "Points"], ["ann", "open", 3], ["bob", "done", 1], ["cat", "open", 2], ["dan", "open", 5], ["eve", "done", 4]];
const TABLE = [{ op: "cells.set", at: "A1", values: ROWS }, { op: "table.add", id: "t1", range: "A1:C6" }];
const rows = (a, b = a) => hooks.X.setSel(a, 0, { range: { r1: a, r2: b, c1: 0, c2: FULL_C } });
const held = (a) => { const c = hooks.X.G.model.sheets.s1.cells[a]; return c?.f ?? c?.v ?? null; };
const open = async (ops, fn, x) => {
  document.querySelectorAll(".toast").forEach((t) => t.remove());
  net.gate = null;
  const p = await openSheet(ops, x), X = hooks.X;
  const others = async (list, there) => { assert.ok(await X.settled()); await sleep(20); const e = await p.agent(list.map((o) => ({ sheet: "s1", ...o }))); assert.ok(!e.r.error, e.r.error); e.hear(); await until(there); };
  const type = (r, c, text, done = true) => { X.setSel(r, c); X.startEdit({ text, origin: "type" }); if (done) X.commitEdit(); };
  const saved = async () => { await until(() => X.settled()); return p.cells(); };
  try { await fn({ p, X, G: X.G, others, type, saved }); } finally { net.gate = null; document.querySelectorAll("dialog").forEach((d) => d.remove()); await p.stop(); }
};

test("rows a filter hides stay when the rows around them are deleted, cleared or made checkboxes", () => open(TABLE, async ({ X, G, saved }) => {
  const t = () => G.sheet().tables[0];
  X.mine.set(t(), { col: "B", filter: { values: ["open"] } }, "me");            // rows 3 and 6 are hidden
  X.setSel(1, 2, { range: { r1: 1, r2: 4, c1: 2, c2: 2 } });
  X.menus.cellMenu(5, 5); pick(/^Clear/); pick(/^Everything/);
  await sleep(0);
  assert.deepEqual([held("C2"), held("C3"), held("C4"), held("C5")], [null, 1, null, null]);
  X.undo();
  await X.setType("checkbox");
  assert.deepEqual([held("C2"), held("C3"), held("C4"), held("C5")], [false, 1, false, false]);
  X.undo();
  rows(1, 4);
  X.menus.headerMenu("row", 5, 5);
  pick(/^Delete these 3 rows$/);
  await sleep(0);
  assert.deepEqual([held("A2"), held("A3"), held("A4")], ["bob", "eve", null]);
  assert.equal((await saved()).A2, "bob");
  X.undo();
  assert.deepEqual([held("A2"), held("A3"), held("A4"), held("C3")], ["ann", "bob", "cat", 1]);
  // one cell filled down takes the one above it on the screen
  X.setSel(3, 0); key("d", { metaKey: true });
  await sleep(0);
  assert.deepEqual([held("A4"), held("A3")], ["ann", "bob"]);
}));

test("a cell being typed in whose row is deleted: the row that takes its place keeps what it holds, and the words are said", () => open(TABLE, async ({ X, G, type, others, saved }) => {
  type(2, 0, "robert", false);
  await others([{ op: "rows.delete", at: 3 }], () => held("A3") === "cat");
  X.commitEdit();
  assert.equal(held("A3"), "cat");
  assert.match(says(), /Not saved: the row or column.*You had typed: robert/);
  assert.equal((await saved()).A3, "cat");
}));

test("a formula being typed goes on reading the cells it was pointed at", () => open(TABLE, async ({ X, G, type, others, saved }) => {
  type(1, 4, "=C3*2+Sheet1!C6", false);
  await others([{ op: "rows.insert", at: 2, count: 2 }], () => held("A4") === "ann");
  assert.equal($(".sx-editor textarea").value, "=C5*2+Sheet1!C8");
  X.commitEdit();
  assert.equal((await saved()).E4, "=C5*2+Sheet1!C8");
  // one only looked at stays as it is
  X.setSel(3, 4); X.startEdit();
  await others([{ op: "rows.insert", at: 1 }], () => held("A5") === "ann");
  const n = G.model.sheets.s1.cells.E5;
  X.commitEdit();
  assert.equal(G.model.sheets.s1.cells.E5, n);
}));

test("a step that can't be taken back leaves its rows, and the ones before it still find their cells", () => open(TABLE, async ({ p, X, type, others, saved }) => {
  type(3, 0, "kate");
  rows(1, 2);
  X.menus.headerMenu("row", 5, 5); pick(/^Insert 2 rows above/);
  await others([{ op: "cells.set", at: "A2", values: [["theirs"]] }], () => held("A2") === "theirs");
  X.undo();
  assert.match(says(), /Can't undo that/);
  assert.deepEqual([held("A2"), held("A6")], ["theirs", "kate"]);
  X.undo();
  assert.deepEqual([held("A2"), held("A6"), held("A4")], ["theirs", "cat", "ann"]);
  p.page.history.redo();
  assert.equal(held("A6"), "kate");
  assert.equal((await saved()).A6, "kate");
}));

test("a table made of what was pasted over itself is a step of its own", () => open([{ op: "cells.set", at: "A1", values: ROWS }, { op: "cells.set", at: "H1", values: [["far"]] }], async ({ X, G, type }) => {
  type(0, 7, "mine");
  X.setSel(0, 0);
  document.activeElement = $(".sx-sink");
  for (const fn of document._listeners.get("paste")) fn({ preventDefault() {}, clipboardData: { getData: (t) => (t === "text/plain" ? ROWS.map((r) => r.join("\t")).join("\n") : "") } });
  await until(() => G.sheet().tables.length === 1);      // (nothing asked: it is the same list)
  assert.equal(dialog(), null);
  X.undo();
  assert.deepEqual([G.sheet().tables.length, held("H1")], [0, "mine"]);
  X.undo();
  assert.equal(held("H1"), "far");
}));

test("a menu closes when others move rows, and a question answered after that changes nothing", () => open([...TABLE, { op: "protect.range", range: "A2:C3", on: true }], async ({ X, type, others, saved }) => {
  rows(4);
  X.menus.headerMenu("row", 5, 5);
  assert.ok(menuRow(/^Delete row 5/));
  await others([{ op: "rows.insert", at: 6 }], () => held("A7") === "eve");
  assert.ok(!menuRow(/^Delete/));
  rows(1);
  X.menus.headerMenu("row", 5, 5); pick(/^Delete row 2/);
  await until(dialog);
  await others([{ op: "rows.insert", at: 2 }], () => held("A3") === "ann");
  await answer();
  assert.deepEqual([held("A2"), held("A3"), held("A4")], [null, "ann", "bob"]);
  assert.match(says(), /moved rows or columns meanwhile/);
  // words typed in a protected cell go to that cell
  type(2, 1, "late");
  await until(dialog);
  await others([{ op: "rows.insert", at: 1, count: 2 }], () => held("A5") === "ann");
  await answer();
  assert.deepEqual([held("B5"), held("B3")], ["late", "Status"]);
  assert.equal((await saved()).B5, "late");
}));

test("rows picked up by their header are put down where they are when others move rows, or a finger rests for the menu", () => open(TABLE, async ({ X, others }) => {
  let moved = null;
  rows(1, 2);
  const take = () => X.groups.startMove({ area: "rowhead", r: 1 }, { clientX: 5, clientY: 40 }, (m) => { moved = m; });
  assert.ok(take());
  await others([{ op: "rows.insert", at: 6 }], () => held("A7") === "eve");
  assert.equal(moved, true);
  moved = null;
  assert.ok(take());
  X.grid.scroller._listeners.get("contextmenu").slice(-1)[0]({});
  assert.equal(moved, true, "the three rows stay selected under the menu");
}));

test("an address still being read when rows go in above fills the cell it was asked for", () => open([...TABLE, { op: "cells.set", at: "F9", values: [["below"]] }], async ({ X, others, saved }) => {
  let go = null;
  net.gate = async (url, o, send) => { if (!url.endsWith("/pull")) return send(); await new Promise((f) => { go = f; }); return new Response(JSON.stringify({ values: [["h"], ["v"]], at: new Date().toISOString() })); };
  const done = X.sources.fill({ url: "https://example.com/a.csv", at: { r: 6, c: 5 } });
  await until(() => go);
  await others([{ op: "rows.insert", at: 1, count: 3 }], () => held("F12") === "below");
  go();
  assert.equal((await done).range, "F10:F11");
  assert.deepEqual([held("F10"), held("F11"), held("F12")], ["h", "v", "below"]);
  assert.equal((await saved()).F10, "h");
}));

test("what was found, and where to look, go along with their cells", () => open([{ op: "cells.set", at: "A1", values: [["x"], ["x"], ["x"], ["x"]] }], async ({ p, X, G, others, saved }) => {
  const opts = { scope: "sel" };
  X.setSel(1, 0, { range: { r1: 1, r2: 2, c1: 0, c2: 0 } });
  const hits = await p.page.findIn("x", opts);
  assert.deepEqual(hits.map((h) => h.a), ["A2", "A3"]);
  await others([{ op: "rows.insert", at: 1 }], () => held("A5") === "x");
  hits[1].go();
  assert.equal(G.sel.r, 3);
  await p.page.replaceIn("x", "y", false, hits[0], opts);
  assert.deepEqual([held("A2"), held("A3"), held("A4")], ["x", "y", "x"]);
  await p.page.replaceIn("x", "y", true, null, opts);
  assert.deepEqual([held("A2"), held("A3"), held("A4"), held("A5")], ["x", "y", "y", "x"]);
  assert.equal((await saved()).A4, "y");
}));

test("Selection in find means the cells selected when the bar opened, also after going to a match in all of the sheet", () => open([{ op: "cells.set", at: "A1", values: [["x"], ["x"], ["x"], ["x"]] }, { op: "cells.set", at: "C1", values: [["x"]] }], async ({ p, X }) => {
  X.setSel(1, 0, { range: { r1: 1, r2: 2, c1: 0, c2: 0 } });
  p.page.findOpened();
  const all = await p.page.findIn("x", { scope: "all" });
  all.at(-1).go();                                   // the last match is selected now: C1
  assert.deepEqual((await p.page.findIn("x", { scope: "sel" })).map((h) => h.a), ["A2", "A3"]);
}));

test("a filter is just for you unless the table is already filtered for everyone, and the switch's focus is on what's picked", () => open(TABLE, async ({ X, G, others }) => {
  try { localStorage.setItem("oa-sheet-who", "all"); } catch {}        // what an older page kept for every sheet
  const t = () => G.sheet().tables[0];
  assert.equal(X.mine.who(t()), "me");
  const html = X.mine.switchHtml("all");
  assert.match(html, /data-who="me" aria-checked="false" tabindex="-1"/);
  assert.match(html, /data-who="all" aria-checked="true" tabindex="0" autofocus/);
  await others([{ op: "filter.set", table: t().id, col: "B", values: ["open"] }], () => Object.keys(t().filters || {}).length > 0);
  assert.equal(X.mine.who(t()), "all");
}));

test("what is typed in a comment after its cell moved is kept on that cell", () => open(TABLE, async ({ X, others }) => {
  X.side.commentOn(3, 0);
  const ta = $(".sx-card textarea"), write = (t) => { ta.value = t; ta._listeners.get("input").forEach((fn) => fn({})); };
  write("is this");
  await others([{ op: "rows.insert", at: 1 }], () => held("A5") === "cat");
  write("is this right?");
  X.side.escape();
  X.side.commentOn(3, 0);
  assert.equal($(".sx-card textarea").value, "", "the cell that stands there now has none");
  X.side.escape();
  X.side.commentOn(4, 0);
  assert.equal($(".sx-card textarea").value, "is this right?");
}));
