// A range that fills from a web address, read again by itself every so many minutes while the sheet is open on a page
// (viewer/sheet-source.js tick, on the fake DOM, a real server and a feed of its own): the dashboards' choices; the same
// rows write nothing; fewer rows, other columns or an error keep what is there and say so in a line; more rows go in
// above a Total, which counts them with the table, the chart and the name, and one Undo takes the reading back; two pages
// or a page and an agent at once make one reading. Made-up words.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { openSheet, sleep, until, type } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

after(() => setTimeout(() => process.exit(), 50));
process.env.OPENRENDER_FSYNC ??= "0";

let csv = "Name,Amount\nRent,100\nFood,30\n", status = 200, hits = 0, hold = null;
const feed = http.createServer(async (q, r) => { hits++; if (hold) await hold; r.writeHead(status, { "content-type": "text/csv" }); r.end(csv); });
await new Promise((ok) => feed.listen(0, "127.0.0.1", ok));
feed.unref();
const url = `http://127.0.0.1:${feed.address().port}/costs.csv`;
process.env.OPENRENDER_DATA_HOSTS = `127.0.0.1:${feed.address().port}`;

const X = () => hooks.X, src = () => X().G.sheet().sources[0];
// the page's clock for its readings, an hour on at each (a reading that kept what was there waits its minute)
let hour = 0;
let P = null;
// (and the server's, which reads it once for all the pages that ask in half its minute)
const later = () => { P?.app.sheets.forgetReadings(); return X().sources.tick(Date.now() + ++hour * 3600000); };
const val = (a) => X().G.model.sheets.s1.cells[a];
// due now: last read an hour ago, every minute
const due = () => { src().at = new Date(Date.now() - 3600000).toISOString(); };
const head = () => X().sources.items(1, 0)[0].items[0].head;
const toasts = () => [...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" | ");
async function open() {
  csv = "Name,Amount\nRent,100\nFood,30\n"; status = 200; hold = null;
  const p = await openSheet([{ op: "cells.set", at: "H20", values: [["far"]] }]);
  P = p;
  await X().sources.fill({ url, at: { r: 0, c: 0 } });
  // under it: a total; over it: a table, a chart and a name
  X().apply([{ op: "cells.set", at: "A4", values: [["Total", "=SUM(B2:B3)"]] }, { op: "cells.set", at: "D2", values: [["paid"]] }, { op: "table.add", range: "A1:B3", name: "Costs" }, { op: "chart.add", type: "bar", range: "A1:B3", at: "E2", id: "ch1" }, { op: "name.set", name: "Amounts", ref: "Sheet1!B2:B3" }]);
  await sleep(300);
  return p;
}
const seqOf = async (p) => (await p.model()).seq;

test("the source's menu has the dashboards' choices; picking one keeps it on the source, and says while the sheet is open", async () => {
  const p = await open();
  try {
    const menu = X().sources.items(1, 0)[0].items, labels = menu.filter((x) => x.label).map((x) => x.label);
    for (const l of ["Refresh now", "Only when asked", "Every minute", "Every 5 minutes", "Every 15 minutes", "Every 30 minutes", "Every hour", "Every day"]) assert.ok(labels.includes(l), l);
    assert.equal(menu.find((x) => x.label === "Only when asked").checked, true);
    menu.find((x) => x.label === "Every 15 minutes").onSelect();
    assert.equal(src().every, 15);
    assert.match(toasts(), /Every 15 minutes while the sheet is open/);
    assert.match(head(), /Every 15 minutes while the sheet is open/);
    await until(async () => (await p.model()).sheets.s1.sources[0].every === 15);
    X().sources.items(1, 0)[0].items.find((x) => x.label === "Only when asked").onSelect();
    assert.equal(src().every, undefined);
  } finally { await p.stop(); }
});

test("read by itself: the same rows write nothing; more rows go in over the Total, which counts them with the table, the chart and the name; one Undo takes the reading back", async () => {
  const p = await open();
  try {
    X().apply([{ op: "source.update", source: src().id, every: 1 }]);
    await sleep(300);
    const seq = await seqOf(p), steps = X().undoTop();
    due(); hits = 0;
    await later();
    assert.equal(hits, 1);
    assert.equal(await seqOf(p), seq, "nothing written");
    assert.equal(X().undoTop(), steps, "no step to undo");
    assert.match(head(), /the same at/);
    // not again before its minute is up
    await X().sources.tick();
    assert.equal(hits, 1);
    // three rows now: two go in over the total
    csv = "Name,Amount\nRent,100\nFood,30\nFuel,50\nGym,20\n";
    due();
    await later();
    const S = X().G.sheet();
    assert.deepEqual([val("A4").v, val("A5").v, val("A6").v, val("B6").f], ["Fuel", "Gym", "Total", "=SUM(B2:B5)"]);
    assert.deepEqual([S.tables[0].range, S.charts[0].range, X().G.model.book.names.Amounts, src().range], ["A1:B5", "A1:B5", "Sheet1!$B$2:$B$5", "A1:B5"]);
    assert.match(toasts(), /4 rows from 127\.0\.0\.1/);
    // one step, one line with one Undo: the reading and what the Total took in with it (0w11b5)
    const undos = [...document.querySelectorAll(".toast")].filter((t) => [...t.querySelectorAll("button")].some((b) => b.textContent === "Undo"));
    assert.equal(undos.length, 1, toasts());
    assert.match(undos[0].textContent, /^4 rows from 127\.0\.0\.1.*\. .*counts? /);
    assert.equal(val("D2").v, "paid", "what was typed beside its rows stays");
    await sleep(300);
    X().undo();
    assert.deepEqual([val("A4").v, val("B4").f, X().G.sheet().tables[0].range, X().G.sheet().charts[0].range, X().G.model.book.names.Amounts, src().range], ["Total", "=SUM(B2:B3)", "A1:B3", "A1:B3", "Sheet1!$B$2:$B$3", "A1:B3"]);
  } finally { await p.stop(); }
});

test("read by itself: fewer rows, other columns or an error keep what is there, and say so in one line", async () => {
  const p = await open();
  try {
    X().apply([{ op: "source.update", source: src().id, every: 1 }]);
    await sleep(300);
    const seq = await seqOf(p);
    for (const [body, code, why] of [
      ["Name,Amount\nRent,100\n", 200, /Not refreshed at .*: 127\.0\.0\.1:\d+ gave 1 row, the sheet has 2\. Refresh now to take it\./],
      ["Item,Cost\nRent,100\nFood,30\n", 200, /Not refreshed at .*: 127\.0\.0\.1:\d+ has other columns now \(Item, Cost\)/],
      ["x", 500, /Not refreshed at .*: .*500/],
    ]) {
      csv = body; status = code; due();
      await later();
      assert.match(head(), why);
      assert.deepEqual([val("A2").v, val("A3").v, val("A4").v], ["Rent", "Food", "Total"]);
    }
    assert.equal(await seqOf(p), seq, "nothing written");
    assert.ok(document.querySelector(".sx-tbtn.noted"));
    // a good one again: the line goes
    csv = "Name,Amount\nRent,100\nFood,35\n"; status = 200; due();
    await later();
    assert.equal(val("B3").v, 35);
    assert.doesNotMatch(head(), /Not refreshed/);
  } finally { await p.stop(); }
});

test("nothing is read by itself while a cell is being typed in or a menu is open", async () => {
  const p = await open();
  try {
    X().apply([{ op: "source.update", source: src().id, every: 1 }]);
    await sleep(300);
    due(); hits = 0;
    X().G.editing = { r: 9, c: 9 };
    await later();
    X().G.editing = null;
    // a menu open
    const m = document.createElement("div"); m.className = "menu"; document.body.append(m);
    await later();
    m.remove();
    assert.equal(hits, 0);
    await later();
    assert.equal(hits, 1);
  } finally { await p.stop(); }
});

test("two pages, or a page and an agent, at once: one reading, written once", async () => {
  const p = await open();
  try {
    const sid = "s1", source = src().id, at = p.at;
    csv = "Name,Amount\nRent,100\nFood,31\n"; hits = 0;
    let free; hold = new Promise((ok) => { free = ok; });
    const both = Promise.all([1, 2].map(() => p.post(`${at}/pull`, { sheet: sid, source, every: 1 })));
    await sleep(100);
    free(); hold = null;
    const [a, b] = await both;
    assert.equal(hits, 1);
    assert.equal([a, b].filter((r) => r.skip).length, 1, JSON.stringify([a, b]));
    // an agent's refresh while a page reads it: that reading, nothing read or written again
    hold = new Promise((ok) => { free = ok; });
    const reading = p.post(`${at}/pull`, { sheet: sid, source, every: 0 });
    await sleep(50);
    const seq = await seqOf(p);
    const agent = p.post(`${at}/sources/${source}/refresh`, { as: "agent", name: "A", client: "agent" });
    await sleep(50);
    free(); hold = null;
    await reading;
    const r = await agent;
    assert.equal(r.unchanged, true, JSON.stringify(r));
    assert.match(r.note, /read a moment ago/);
    assert.equal(hits, 2);
    assert.equal(await seqOf(p), seq);
  } finally { await p.stop(); }
});

test("an agent's refresh that gives the same rows writes nothing, and says so", async () => {
  const p = await open();
  try {
    const seq = await seqOf(p), source = src().id;
    const r = await p.post(`${p.at}/sources/${source}/refresh`, { as: "agent", name: "A", client: "agent" });
    assert.equal(r.unchanged, true, JSON.stringify(r));
    assert.match(r.note, /the same rows/);
    assert.equal(await seqOf(p), seq);
  } finally { await p.stop(); }
});

// ---------- what somebody changed in the range since the last reading

test("a cell typed in the range: a reading by itself leaves it and says so; Refresh now replaces it, one Undo takes that back, and then it goes on by itself", async () => {
  const p = await open();
  try {
    X().apply([{ op: "source.update", source: src().id, every: 1 }]);
    type("B3", "999");
    await sleep(300);
    hits = 0;
    await later();
    assert.equal(val("B3").v, 999);
    assert.equal(hits, 0, "nothing read");
    assert.match(head(), /(?<![:\w])B3 was changed here, so it no longer refreshes by itself\. Refresh now replaces it\./);
    assert.doesNotMatch(head(), /Not refreshed at/);
    assert.ok(document.querySelector(".sx-tbtn.noted"));
    assert.equal((await p.cells()).B3, 999);
    // a person's Refresh now replaces it, and one Undo takes that back
    await X().sources.refresh(src().id);
    assert.equal(val("B3").v, 30);
    assert.doesNotMatch(head(), /changed here/);
    await sleep(300);
    X().undo();
    assert.equal(val("B3").v, 999);
    X().redo();
    assert.equal(val("B3").v, 30);
    await sleep(300);
    // and by itself again
    csv = "Name,Amount\nRent,100\nFood,31\n";
    await later();
    assert.equal(val("B3").v, 31);
  } finally { await p.stop(); }
});

test("a change undone by the person who made it lets it go on by itself", async () => {
  const p = await open();
  try {
    X().apply([{ op: "source.update", source: src().id, every: 1 }]);
    type("B3", "999");
    await sleep(300);
    await later();
    assert.equal(val("B3").v, 999);
    X().undo();
    assert.equal(val("B3").v, 30);
    await sleep(300);
    csv = "Name,Amount\nRent,100\nFood,32\n";
    await later();
    assert.equal(val("B3").v, 32);
    assert.doesNotMatch(head(), /changed here/);
  } finally { await p.stop(); }
});

test("the range sorted: a reading by itself keeps the order, and says which cells", async () => {
  const p = await open();
  try {
    X().apply([{ op: "source.update", source: src().id, every: 1 }]);
    X().apply([{ op: "sort", sheet: "s1", at: 1, c1: 0, c2: 1, order: [1, 0] }]);
    await sleep(300);
    assert.deepEqual([val("A2").v, val("A3").v], ["Food", "Rent"]);
    await later();
    assert.deepEqual([val("A2").v, val("A3").v], ["Food", "Rent"]);
    assert.match(head(), /A2:B2 and A3:B3 were changed here, so it no longer refreshes by itself/);
  } finally { await p.stop(); }
});

test("two tabs: one types in the range, the other's reading by itself comes after it: the server writes nothing, in either order", async () => {
  const p = await open();
  try {
    X().apply([{ op: "source.update", source: src().id, every: 1 }]);
    await sleep(300);
    const before = await p.model(), id = src().id;
    // the other tab read it before the typing reached the server, and writes after it
    type("B3", "999");
    await sleep(400);
    csv = "Name,Amount\nRent,100\nFood,33\n";
    const r = await p.post(`${p.at}/ops`, { ops: [{ op: "source.fill", sheet: "s1", source: id, values: [["Name", "Amount"], ["Rent", 100], ["Food", 33]], auto: true }], on: { seq: before.seq, run: before.run, by: ["tabA"] }, client: "tabA" });
    assert.match(JSON.stringify(r), /(?<![:\w])B3 was changed here, so it no longer refreshes by itself/);
    assert.equal((await p.cells()).B3, 999);
    assert.equal(val("B3").v, 999);
  } finally { await p.stop(); }
  // the other order: the reading gets there first, then what is typed: both are there, the typing last
  const q = await open();
  try {
    X().apply([{ op: "source.update", source: src().id, every: 1 }]);
    await sleep(300);
    const before = await q.model(), id = src().id;
    const first = await q.post(`${q.at}/ops`, { ops: [{ op: "source.fill", sheet: "s1", source: id, values: [["Name", "Amount"], ["Rent", 101], ["Food", 30]], auto: true }], on: { seq: before.seq, run: before.run, by: ["tabA"] }, client: "tabA" });
    assert.ok(!first.error, JSON.stringify(first));
    type("B3", "999");
    await sleep(400);
    assert.deepEqual([(await q.cells()).B2, (await q.cells()).B3], [101, 999]);
  } finally { await q.stop(); }
});

test("the page hears from the server that its reading by itself was refused: the quiet line, no error, nothing to undo", async () => {
  const p = await open();
  try {
    X().apply([{ op: "source.update", source: src().id, every: 1 }]);
    await sleep(300);
    // an agent changes B3 on the server; this page hasn't heard yet
    await p.post(`${p.at}/ops`, { ops: [{ op: "cells.set", at: "B3", values: [[555]] }], as: "agent", name: "A", client: "agent" });
    csv = "Name,Amount\nRent,100\nFood,34\n";
    const steps = X().undoTop();
    await later();
    await until(() => /changed here/.test(head()), 5000).catch(() => {});
    assert.match(head(), /(?<![:\w])B3 was changed here, so it no longer refreshes by itself/);
    assert.doesNotMatch(toasts(), /Not saved/);
    await until(async () => val("B3")?.v === 555, 5000).catch(() => {});
    assert.equal(val("B3").v, 555);
    assert.equal(X().undoTop(), steps);
    assert.equal((await p.cells()).B3, 555);
  } finally { await p.stop(); }
});

test("an agent's refresh right after a page's reading kept what was there (fewer rows, other columns) puts that reading in; it isn't told nothing changed", async () => {
  const p = await open();
  try {
    const sid = "s1", source = src().id, at = p.at;
    // fewer rows: the page keeps what is there
    csv = "Name,Amount\nRent,100\n"; hits = 0;
    const page = await p.post(`${at}/pull`, { sheet: sid, source, every: 1 });
    assert.equal(page.plan.kind, "fewer");
    const r = await p.post(`${at}/sources/${source}/refresh`, { as: "agent", name: "A", client: "agent" });
    assert.notEqual(r.unchanged, true, JSON.stringify(r));
    assert.equal(r.rows, 1);
    assert.equal(hits, 1, "that reading, not another");
    const c = await p.cells();
    assert.deepEqual([c.A2, c.B2, c.A3], ["Rent", 100, undefined]);
    // other columns, and the agent writes over what is in the way
    P.app.sheets.forgetReadings();
    csv = "Name,Amount,Paid\nRent,100,yes\n";
    assert.equal((await p.post(`${at}/pull`, { sheet: sid, source, every: 1 })).plan.kind, "columns");
    const r2 = await p.post(`${at}/sources/${source}/refresh`, { as: "agent", name: "A", client: "agent", over: true });
    assert.notEqual(r2.unchanged, true, JSON.stringify(r2));
    assert.equal((await p.cells()).C2, "yes");
  } finally { await p.stop(); }
});

test("two pages on two servers read it by themselves at once (the hosted site): the rows go in once, the Total stays right under them (0h16a4)", async () => {
  const p = await open();
  try {
    const m = await p.model(), x = m.sheets.s1.sources[0], now = new Date().toISOString();
    const values = [["Name", "Amount"], ["Rent", 100], ["Food", 30], ["Fuel", 50], ["Gym", 20]];
    // what each page sends for the same reading: two rows in over the Total, then the fill, since the reading both saw
    const batch = () => [{ op: "rows.insert", sheet: "s1", at: 4, count: 2, widen: true }, { op: "source.fill", sheet: "s1", source: x.id, values, time: now, auto: true, since: x.at }];
    const a = await p.post(`${p.at}/ops`, { ops: batch(), client: "page-a" });
    assert.ok(!a.error, a.error);
    const b = await p.post(`${p.at}/ops`, { ops: batch(), client: "page-b" });
    assert.match(String(b.error), /read meanwhile, by another page/);
    const cells = await p.cells();
    assert.deepEqual([cells.A4, cells.A5, cells.A6, cells.B6, cells.A7, cells.A8], ["Fuel", "Gym", "Total", "=SUM(B2:B5)", undefined, undefined], "no blank rows over the Total");
  } finally { await p.stop(); }
});
