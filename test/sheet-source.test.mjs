// Ranges that fill from a web address or a file: what goes into the cells, what a refresh may and may not write over,
// what follows when rows and columns move, undo, and the server reading the address (never a private one unasked).
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { startServer } from "./helpers.mjs";
import { emptyBook, emptySheet, applySheetOps, normalizeSheet, sheetText, fillOver } from "../viewer/sheet-ops.js";

const T = "2026-12-19T10:00:00.000Z";
const book = () => ({ book: { ...emptyBook(), sheets: [{ id: "s1", name: "Sheet1" }] }, sheets: { s1: emptySheet() } });
const S = (m) => m.sheets[m.book.sheets[0].id];
const at = (m, a) => S(m).cells[a]?.v ?? null;
const add = (more) => ({ op: "source.add", at: "B2", id: "i1", kind: "url", url: "https://example.com/a.csv", time: T, values: [["Name", "Amount"], ["Ann", "12"], ["Bo", "1,250"]], ...more });
const fill = (values, more) => ({ op: "source.fill", source: "i1", time: T, values, ...more });

test("a source fills its range: names as text, the rest read as typed, never a formula", () => {
  const m = book();
  const { results } = applySheetOps(m, [add({ values: [["2024", "=A1"], ["12", "=1+1"], ["2026-01-05", "'quoted"], [null, "true"]] })]);
  assert.deepEqual(results[0], { sheet: "s1", id: "i1", range: "B2:C5" });
  assert.equal(at(m, "B2"), "2024");
  assert.equal(at(m, "C2"), "=A1");
  assert.equal(S(m).cells.C2.f, undefined);
  assert.equal(at(m, "B3"), 12);
  assert.equal(at(m, "C3"), "=1+1");
  assert.equal(S(m).cells.C3.f, undefined);
  assert.equal(typeof at(m, "B4"), "number");
  assert.equal(at(m, "C4"), "'quoted");
  assert.equal(at(m, "C5"), true);
  assert.deepEqual(S(m).sources, [{ id: "i1", range: "B2:C5", kind: "url", url: "https://example.com/a.csv", at: T, rows: 3, cols: 2 }]);
  assert.deepEqual(normalizeSheet(JSON.parse(sheetText(S(m)))).sources, S(m).sources);
});

test("raw keeps text that looks like a number or a date as text", () => {
  const m = book();
  applySheetOps(m, [add({ raw: true, values: [["zip", "n"], ["00123", 5], ["2026-01-05", false]] })]);
  assert.deepEqual([at(m, "B3"), at(m, "C3"), at(m, "B4"), at(m, "C4")], ["00123", 5, "2026-01-05", false]);
});

test("a refresh keeps formats, empties what is gone, and takes a table on just its range along", () => {
  const m = book();
  applySheetOps(m, [add(), { op: "cells.format", range: "B3:B4", style: { b: 1 } }, { op: "table.add", range: "B2:C4", name: "Feed" }]);
  applySheetOps(m, [fill([["Name", "Amount"], ["Cy", "1"], ["Di", "2"], ["Ed", "3"]])]);
  assert.deepEqual([at(m, "B5"), at(m, "C5")], ["Ed", 3]);
  assert.equal(S(m).cells.B3.s?.b, 1);
  assert.equal(S(m).tables[0].range, "B2:C5");
  applySheetOps(m, [fill([["Name", "Amount"], ["Cy", "1"]])]);
  assert.equal(S(m).sources[0].range, "B2:C3");
  assert.equal(S(m).tables[0].range, "B2:C3");
  assert.deepEqual([at(m, "B4"), at(m, "C5")], [null, null]);
  assert.equal(S(m).cells.B4.s?.b, 1);
});

test("a fill never writes over cells outside its range unasked", () => {
  const m = book();
  applySheetOps(m, [{ op: "cells.set", at: "C3", values: [["mine"]] }]);
  assert.throws(() => applySheetOps(m, [add()]), /cell C3 holds something/);
  assert.equal(at(m, "C3"), "mine");
  assert.equal((S(m).sources || []).length, 0);
  applySheetOps(m, [{ op: "cells.clear", range: "C3" }, add(), { op: "cells.set", at: "B5", values: [["total"], ["more"]] }]);
  const more = [["Name", "Amount"], ["a", "1"], ["b", "2"], ["c", "3"], ["d", "4"]];
  const was = sheetText(S(m));
  assert.deepEqual(fillOver(S(m), more, { r1: 1, c1: 1, r2: 3, c2: 2 }).hit, ["B5", "B6"]);
  assert.throws(() => applySheetOps(m, [fill(more)]), /2 cells \(B5, B6\) hold something/);
  assert.equal(sheetText(S(m)), was);
  const { undo } = applySheetOps(m, [fill(more, { over: true })], { undo: true });
  assert.equal(at(m, "B6"), "d");
  applySheetOps(m, undo);
  assert.equal(sheetText(S(m)), was);
});

test("rows or columns put in between are asked about before they are written over", () => {
  for (const op of [{ op: "cols.insert", at: "C", count: 1 }, { op: "rows.insert", at: 4, count: 1 }]) {
    const m = book();
    applySheetOps(m, [add(), op]);
    assert.throws(() => applySheetOps(m, [fill([["Name", "Amount"], ["a", "1"], ["b", "2"]])]), /added inside/);
    applySheetOps(m, [fill([["Name", "Amount"], ["a", "1"], ["b", "2"]], { over: true })]);
    assert.equal(S(m).sources[0].range, "B2:C4");
    applySheetOps(m, [fill([["Name", "Amount"], ["a", "1"]])]);
  }
});

test("the range follows rows and columns put in, taken out and moved, and goes with its last cell", () => {
  const m = book();
  applySheetOps(m, [add(), { op: "rows.insert", at: 1, count: 2 }, { op: "cols.move", from: "B:C", to: "F" }].slice(0, 2));
  assert.equal(S(m).sources[0].range, "B4:C6");
  applySheetOps(m, [{ op: "cols.delete", at: "B", count: 2 }]);
  assert.equal((S(m).sources || []).length, 0);
});

test("what can't be a source is refused with the sheet as it was", () => {
  const m = book();
  applySheetOps(m, [add()]);
  const was = sheetText(S(m));
  for (const [op, why] of [
    [add({ id: "i2", at: "C3", over: true }), /run into B2:C4/],
    [add({ id: "i2", at: "H1", url: "ftp://x" }), /http/],
    [add({ id: "i2", at: "H1", url: "https://ann:secret@example.com/" }), /password/],
    [add({ id: "i2", at: "H1", kind: "file" }), /name is the file/],
    [add({ id: "i2", at: "H1", values: [] }), /list of rows/],
    [add({ id: "i2", at: "H1", values: [["a"], [{ f: "=1" }]] }), /a value is/],
    [add({ id: "i2", at: "H1", time: "soon" }), /time/],
    [{ op: "source.fill", source: "nope", values: [["a"]] }, /no source/],
  ]) assert.throws(() => applySheetOps(m, [op]), why);
  assert.equal(sheetText(S(m)), was);
});

test("stopping keeps the cells; a copy of the sheet has its own", () => {
  const m = book();
  applySheetOps(m, [add(), { op: "sheet.duplicate", sheet: m.book.sheets[0].id, id: "s9" }]);
  assert.notEqual(m.sheets.s9.sources[0].id, "i1");
  const { undo } = applySheetOps(m, [{ op: "source.remove", source: "i1" }], { undo: true });
  assert.equal(at(m, "B3"), "Ann");
  assert.equal(S(m).sources.length, 0);
  applySheetOps(m, undo);
  assert.equal(S(m).sources[0].id, "i1");
});

// ---------- the server

let srv, feed, feedUrl, answer = { type: "text/csv", body: "Name,Amount\nAnn,12\n" }, id;
before(async () => {
  feed = http.createServer((q, r) => { r.writeHead(answer.status || 200, { "content-type": answer.type }); r.end(answer.body); });
  await new Promise((ok) => feed.listen(0, "127.0.0.1", ok));
  feedUrl = `http://127.0.0.1:${feed.address().port}/feed`;
  process.env.OPENRENDER_DATA_HOSTS = `127.0.0.1:${feed.address().port}`;
  srv = await startServer();
  srv.api = async (m, p, b) => { const r = await fetch(srv.url + p, { method: m, ...(b ? { body: JSON.stringify(b), headers: { "content-type": "application/json" } } : {}) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  id = (await srv.api("POST", "/api/artifacts", { type: "sheet", title: "Feed" })).body.id;
});
after(async () => { feed?.close(); await srv?.stop?.(); });
const post = (p, b) => srv.api("POST", `/api/artifacts/${id}/sheet/${p}`, b);
const shown = async () => (await srv.api("GET", `/api/artifacts/${id}/sheet/values`)).body;

test("the server reads an address, fills the range, and reads it again", async () => {
  const r = await post("sources", { url: feedUrl, at: "A1" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.range, r.body.rows], ["A1:B2", 1]);
  let v = await shown();
  assert.equal(v.rows[1][1], "12");
  assert.equal(v.sources[0].url, feedUrl);
  answer = { type: "application/json", body: JSON.stringify([{ Name: "Ann", Amount: 1 }, { Name: "007", Amount: 2 }]) };
  const f = await post(`sources/${r.body.source}/refresh`, {});
  assert.equal(f.body.range, "A1:B3", JSON.stringify(f.body));
  v = await shown();
  assert.equal(v.rows[2][0], "007");
  assert.ok(v.sources[0].at >= r.body.at);
});

test("a refresh that finds nothing, an error or someone's cells changes nothing", async () => {
  const src = (await shown()).sources[0].id, was = JSON.stringify(await shown());
  for (const [a, why] of [
    [{ type: "text/html", status: 500, body: "x" }, /answered 500/], [{ type: "application/json", body: "{oops" }, /can't be read/],
    [{ type: "application/json", body: "{\"a\":{\"b\":1}}" }, /no rows/], [{ type: "text/csv", body: "" }, /no rows/],
  ]) {
    answer = a;
    const r = await post(`sources/${src}/refresh`, {});
    assert.ok(r.status >= 400, String(r.status));
    assert.match(JSON.stringify(r.body), why);
    assert.equal(JSON.stringify(await shown()), was);
  }
  await post("ops", { ops: [{ op: "cells.set", at: "A4", values: [["mine"]] }] });
  answer = { type: "text/csv", body: "Name,Amount\na,1\nb,2\nc,3\n" };
  const r = await post(`sources/${src}/refresh`, {});
  assert.equal(r.status, 400);
  assert.match(JSON.stringify(r.body), /A4 holds something/);
  assert.equal((await shown()).rows[3][0], "mine");
  assert.equal((await post(`sources/${src}/refresh`, { over: true })).status, 200);
  assert.equal((await shown()).rows[3][0], "c");
});

test("private addresses, passwords and other people's files are refused", async () => {
  for (const url of ["http://127.0.0.1:1/x", "http://localhost/x", "http://169.254.169.254/latest", "http://10.0.0.1/", "http://[::1]/", "file:///etc/passwd"]) {
    const r = await post("pull", { url });
    assert.equal(r.status, 403, `${url} ${JSON.stringify(r.body)}`);
  }
  assert.equal((await post("sources", { url: "https://a:b@example.invalid/x", at: "H1" })).status >= 400, true);
  assert.equal((await post("pull", { file: "/etc/passwd" })).status, 400);
});

test("a file fills a range too, and is given again to refresh it", async () => {
  const r = await post("sources", { text: "x\ty\n1\t2\n", file: "n.tsv", at: "K1" });
  assert.equal(r.body.range, "K1:L2", JSON.stringify(r.body));
  assert.equal((await post(`sources/${r.body.source}/refresh`, {})).status, 400);
  const f = await post(`sources/${r.body.source}/refresh`, { text: "x\ty\n3\t4\n5\t6\n", file: "n.tsv" });
  assert.equal(f.body.range, "K1:L3", JSON.stringify(f.body));
});

test("an agent's fill and refresh are undone as one change, the list of sources with them", async () => {
  const was = await shown();
  const r = await post("sources", { url: feedUrl, at: "P1", as: "agent", name: "Agent" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await shown()).sources.length, was.sources.length + 1);
  const u = await srv.api("POST", `/api/artifacts/${id}/agent/changes/latest/undo`, {});
  assert.equal(u.status, 200, JSON.stringify(u.body));
  const now = await shown(), full = (v) => v.rows.map((x) => x.join("|").replace(/\|+$/, ""));
  assert.deepEqual([now.sources, full(now)], [was.sources, full(was)]);
});
