// An Excel file of a sheet, sent out and come back changed by somebody else (a bookkeeper): it lands beside that sheet as
// their changes to take or leave, not as a second sheet; nothing in the sheet changes by itself; their comments come as
// comments on the same cells; what he changed here since it went out isn't one of theirs. Imported on home, dropped on
// the sheet, or by an agent. Made-up figures.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { readXlsx, xlsx } from "../lib/xlsx.mjs";
import { readBack } from "../lib/xlsx-back.mjs";
import { bookkeeper } from "./fixtures/bookkeeper.mjs";
import { importSheet, sheetImported } from "../mcp/sheet-file.mjs";
import { takeOps, writtenIn } from "../viewer/sheet-back.js";
import { compareValues } from "../viewer/sheet-compare.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });
const call = async (method, p, body, raw) => { const r = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": raw ? "application/octet-stream" : "application/json" }, body: body == null ? undefined : raw ? body : JSON.stringify(body) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { status: r.status, body: j }; };
const agentCall = async (method, p, body, type) => { const r = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) }); const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };
const CSV = "Date,Counterparty,Amount,Category\n2026-01-02,CardPay BV,512.40,Sales\n2026-01-02,Bakkerij Korenaar,-164.20,Bakery\n2026-01-05,Energie Samen,-612.40,Energy\n2026-01-08,Koffiebranderij Noord,-268.14,Coffee\n";

test("an Excel file of this sheet comes back beside it as the bookkeeper's changes, its comments as comments; nothing changes by itself", async () => {
  const made = await call("POST", `/api/artifacts/import?${new URLSearchParams({ file: "bank.csv", title: "Café bank" })}`, CSV, true);
  const id = made.body.id;
  const sent = Buffer.from(await (await fetch(`${S.url}/api/artifacts/${id}/sheet/export?format=xlsx`)).arrayBuffer());
  assert.equal(readBack(sent).source, id, "the file says which sheet it is");
  // he goes on here after sending it: a figure of his own, which the file knows nothing of
  const sid = (await call("GET", `/api/artifacts/${id}/sheet`)).body.book.sheets[0].id;
  assert.equal((await call("POST", `/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.set", sheet: sid, at: "C2", values: [[515.4]] }] })).status, 200);
  const before = (await call("GET", `/api/artifacts/${id}/sheet`)).body;
  assert.equal(before.sheets[sid].cells.C2.v, 515.4);
  const list0 = (await call("GET", "/api/artifacts")).body.length;

  const r = await call("POST", `/api/artifacts/import?${new URLSearchParams({ file: "Café bank (Mira).xlsx" })}`, bookkeeper(sent), true);
  assert.equal(r.status, 200);
  assert.equal(r.body.id, id, "onto the sheet it was sent from");
  assert.equal((await call("GET", "/api/artifacts")).body.length, list0, "no second sheet");
  assert.equal(r.body.by, "Mira Smit");
  assert.deepEqual(r.body.cells.filter((c) => c.at[0] !== "E").map((c) => [c.at, c.was, c.now]).sort(), [["C3", "-164.20", "-146.2"], ["D5", "Coffee", "Coffee beans"]].sort(), "her two figures, not his 515.40 since");
  assert.deepEqual(r.body.cells.filter((c) => c.at[0] === "E").map((c) => c.now), ["VAT code", "H", "L", "H", "L"], "and her column, where it goes");
  // what an agent is handed, to take all of it when the user says so: edit_sheet's own ops
  assert.deepEqual(r.body.plan.filter((o) => o.at === "C3" || o.at === "E1"), [{ op: "cells.set", sheet: "Café bank", at: "C3", values: [[-146.2]] }, { op: "cells.set", sheet: "Café bank", at: "E1", values: [["VAT code"], ["H"], ["L"], ["H"], ["L"]] }], "her column as one write");
  assert.deepEqual(r.body.tabs.map((t) => [t.cells, t.cols, t.colNames]), [[2, 1, ["E"]]], "and a column put in");
  assert.equal(r.body.comments, 2);
  const after = (await call("GET", `/api/artifacts/${id}/sheet`)).body;
  assert.deepEqual(after.sheets, before.sheets, "nothing in the sheet changed by itself");
  const threads = (await call("GET", `/api/artifacts/${id}/comments`)).body.threads;
  assert.deepEqual(threads.map((t) => [t.anchor.cell, t.messages[0].text]).sort(), [["C3", "Mira Smit (in Excel): The receipt says 146.20."], ["E1", "Mira Smit (in Excel): H is 21%, L is 9%. Fill the rest the same way."]]);

  // the page reads it: the file's tabs, and the sheet as it went out to mark against
  const backs = (await call("GET", `/api/artifacts/${id}/sheet/back`)).body;
  assert.equal(backs.length, 1); assert.equal(backs[0].by, "Mira Smit");
  const one = (await call("GET", `/api/artifacts/${id}/sheet/back/${backs[0].id}`)).body;
  assert.equal(one.sheets[sid].cells.C3.v, -146.2);
  assert.equal(one.base.sheets[sid].cells.C2.v, 512.4, "as it went out");
  // the same file again: no second set of comments
  const again = await call("POST", `/api/artifacts/${id}/sheet/import?${new URLSearchParams({ format: "xlsx", name: "Café bank (Mira).xlsx" })}`, bookkeeper(sent), true);
  assert.equal(again.body.backTo, true); assert.equal(again.body.comments, 0);
  assert.equal((await call("GET", `/api/artifacts/${id}/comments`)).body.threads.length, 2);
  // left: gone
  for (const b of (await call("GET", `/api/artifacts/${id}/sheet/back`)).body) assert.equal((await call("DELETE", `/api/artifacts/${id}/sheet/back/${b.id}`)).status, 200);
  assert.deepEqual((await call("GET", `/api/artifacts/${id}/sheet/back`)).body, []);
  assert.equal((await call("GET", `/api/artifacts/${id}/sheet/back/${backs[0].id}`)).status, 404);
});

test("his own note on a cell goes out and comes back as that note: not as a comment, and a change only when they wrote over it", async () => {
  const id = (await call("POST", `/api/artifacts/import?${new URLSearchParams({ file: "notes.csv", title: "Notes" })}`, CSV, true)).body.id, at = `/api/artifacts/${id}/sheet`;
  const sid = (await call("GET", at)).body.book.sheets[0].id;
  assert.equal((await call("POST", `${at}/ops`, { ops: [{ op: "cells.put", sheet: sid, cells: { C2: { v: 512.4, note: "Ask Joris" } } }] })).status, 200);
  assert.equal((await call("GET", at)).body.sheets[sid].cells.C2.note, "Ask Joris");
  const sent = Buffer.from(await (await fetch(`${S.url}${at}/export?format=xlsx`)).arrayBuffer());
  const changed = (fn) => { const wb = readXlsx(sent), b = readBack(sent), m = { book: wb.book, sheets: wb.sheets }; fn(m.sheets[m.book.sheets[0].id].cells); return xlsx(m, { source: { id: b.source, sent: b.sent } }); };
  const a = await call("POST", "/api/artifacts/import?file=notes-a.xlsx", changed((C) => { C.C3 = { ...C.C3, v: -146.2 }; }), true);
  assert.deepEqual([a.body.id, a.body.comments || 0, a.body.cells.map((c) => [c.at, c.now])], [id, 0, [["C3", "-146.20"]]]);
  const b = await call("POST", "/api/artifacts/import?file=notes-b.xlsx", changed((C) => { C.C2 = { ...C.C2, note: "Joris says yes" }; }), true);
  assert.deepEqual([b.body.id, b.body.comments || 0, b.body.cells.map((c) => c.at)], [id, 0, ["C2"]], "her words over his: a change of the cell, to take or leave");
  assert.equal((await call("GET", `/api/artifacts/${id}/comments`)).body.threads.length, 0);
});

test("a file that isn't one of this sheet's, or of no sheet here, comes in as before", async () => {
  const made = await call("POST", `/api/artifacts/import?${new URLSearchParams({ file: "a.csv", title: "A" })}`, CSV, true);
  const other = await call("POST", `/api/artifacts/import?${new URLSearchParams({ file: "b.csv", title: "B" })}`, CSV, true);
  const fromA = Buffer.from(await (await fetch(`${S.url}/api/artifacts/${made.body.id}/sheet/export?format=xlsx`)).arrayBuffer());
  // into B (the file of A): new tabs in B, as an import with an id always did
  const r = await call("POST", `/api/artifacts/${other.body.id}/sheet/import?format=xlsx&name=a.xlsx`, fromA, true);
  assert.ok(r.body.sheets?.length, "tabs in it");
  // A's file, unchanged, on home: nothing to take, so a sheet of its own
  const same = await call("POST", `/api/artifacts/import?${new URLSearchParams({ file: "a.xlsx" })}`, fromA, true);
  assert.notEqual(same.body.id, made.body.id);
  // a plain Excel file
  const plain = await call("POST", `/api/artifacts/import?${new URLSearchParams({ file: "plain.xlsx" })}`, xlsx(readXlsx(fromA)), true);
  assert.ok(plain.body.id && plain.body.id !== made.body.id);
});

test("an agent given the file (import_file, no id): onto the sheet it was sent from, with where each change goes and the edit that takes it", async () => {
  const made = await call("POST", `/api/artifacts/import?${new URLSearchParams({ file: "bank.csv", title: "Café bank 2" })}`, CSV, true);
  const sent = Buffer.from(await (await fetch(`${S.url}/api/artifacts/${made.body.id}/sheet/export?format=xlsx`)).arrayBuffer());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "back-")), file = path.join(dir, "Café bank (Mira).xlsx");
  fs.writeFileSync(file, bookkeeper(sent));
  const list0 = (await call("GET", "/api/artifacts")).body.length;
  const r = await importSheet({ call: agentCall, name: "Claude", path: file });
  const said = sheetImported(r, "link");
  assert.equal((await call("GET", "/api/artifacts")).body.length, list0, "no new sheet");
  assert.match(said, new RegExp(`^It came back onto "Café bank 2" \\(${made.body.id}\\), the sheet it was sent from, as Mira Smit's changes`));
  assert.match(said, /^- C3 on “Café bank 2”: -164\.20 → -146\.2$/m);
  assert.match(said, /^2 comments by Mira Smit/m);
  const edit = JSON.parse(/edit_sheet (\{.*\})$/m.exec(said)[1]);
  assert.equal(edit.id, made.body.id);
  // taken by the agent with that edit: the sheet as she has it
  await agentCall("POST", `/api/artifacts/${made.body.id}/sheet/ops`, { ops: edit.ops });
  const now = (await call("GET", `/api/artifacts/${made.body.id}/sheet`)).body, c = now.sheets[now.book.sheets[0].id].cells;
  assert.deepEqual([c.C3.v, c.D5.v, c.E1.v, c.E5.v], [-146.2, "Coffee beans", "VAT code", "L"]);
  assert.deepEqual((await call("GET", `/api/artifacts/${made.body.id}/sheet/back`)).body, [], "all of it in: nothing waits any more");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("the same file brought back twice: one set of changes waits, not two of the same", async () => {
  const made = await call("POST", `/api/artifacts/import?${new URLSearchParams({ file: "bank.csv", title: "Twice bank" })}`, CSV, true);
  const id = made.body.id;
  const back = bookkeeper(Buffer.from(await (await fetch(`${S.url}/api/artifacts/${id}/sheet/export?format=xlsx`)).arrayBuffer()));
  const q = new URLSearchParams({ file: "Twice bank (Mira).xlsx" });
  const a = await call("POST", `/api/artifacts/import?${q}`, back, true);
  const b = await call("POST", `/api/artifacts/import?${q}`, back, true);
  assert.equal(b.body.back, a.body.back, "the one waiting");
  assert.equal((await call("GET", `/api/artifacts/${id}/sheet/back`)).body.length, 1);
});

test("sent from Your renders (with the page's retry mark) an Excel file still comes back beside its sheet; new=1 makes a sheet of its own", async () => {
  const made = await call("POST", `/api/artifacts/import?${new URLSearchParams({ file: "till.csv", title: "Till" })}`, CSV, true);
  const id = made.body.id;
  const sent = Buffer.from(await (await fetch(`${S.url}/api/artifacts/${id}/sheet/export?format=xlsx`)).arrayBuffer());
  const n = (await call("GET", "/api/artifacts")).body.length;
  const r = await call("POST", `/api/artifacts/import?${new URLSearchParams({ file: "Till (Mira).xlsx", mid: "till-home-0001" })}`, bookkeeper(sent), true);
  assert.equal(r.body.id, id, "onto the sheet it was sent from");
  assert.ok(r.body.back);
  assert.equal((await call("GET", "/api/artifacts")).body.length, n, "no second sheet");
  const fresh = await call("POST", `/api/artifacts/import?${new URLSearchParams({ file: "Till (Mira).xlsx", mid: "till-home-0002", new: "1" })}`, bookkeeper(sent), true);
  assert.notEqual(fresh.body.id, id);
  assert.ok(!fresh.body.back);
  assert.equal((await call("GET", "/api/artifacts")).body.length, n + 1);
});

// ---------- what may never happen: theirs on another row or tab, or his changes called theirs

const ops = async (id, list) => { const r = await call("POST", `/api/artifacts/${id}/sheet/ops`, { ops: list }); assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300)); return r.body; };
const sheetOf = async (id) => (await call("GET", `/api/artifacts/${id}/sheet`)).body;
const exported = async (id) => Buffer.from(await (await fetch(`${S.url}/api/artifacts/${id}/sheet/export?format=xlsx`)).arrayBuffer());
const onHome = (buf, name) => call("POST", `/api/artifacts/import?${new URLSearchParams({ file: name })}`, buf, true);
const waiting = async (id) => (await call("GET", `/api/artifacts/${id}/sheet/back`)).body;
const made = async (title, csv) => { const id = (await call("POST", `/api/artifacts/import?${new URLSearchParams({ file: "x.csv", title })}`, csv, true)).body.id; return { id, sid: (await sheetOf(id)).book.sheets[0].id }; };
// the file changed in Excel: change(cells of the first tab, the workbook), saved again with the mark it came with
const inExcel = (buf, change) => { const m = readXlsx(buf), b = readBack(buf); change(m.sheets[m.book.sheets[0].id].cells, m); return xlsx(m, { source: { id: b.source, sent: b.sent } }); };
// what the page's Take all does with one that waits (viewer/sheet.js)
async function takeAll(id, pick) {
  const [b] = await waiting(id), d = (await call("GET", `/api/artifacts/${id}/sheet/back/${b.id}`)).body, live = await sheetOf(id), file = { book: d.book, sheets: d.sheets };
  const r = takeOps(compareValues(writtenIn(d.base, d.out), file), file, live, pick, d.base);
  if (r.ops.length) await ops(id, r.ops);
  return r;
}
const plain = (S) => Object.fromEntries(Object.entries(S.cells).map(([a, c]) => [a, c.f ?? c.v]));
const COSTS = "Item,Amount\nRent,1000\nPower,200\nCoffee,300\nBread,400\n";

test("a tab they put in front of his: his tab keeps its cells, theirs is beside it", async () => {
  const { id, sid } = await made("Costs in front", COSTS);
  const was = plain((await sheetOf(id)).sheets[sid]);
  const r = await onHome(inExcel(await exported(id), (cells, m) => { m.book.sheets.unshift({ id: "zz", name: "My notes" }); m.sheets.zz = { cells: { A1: { v: "Ask Joris about the rent" } } }; }), "costs.xlsx");
  assert.equal(r.body.id, id);
  assert.equal(r.body.said, "tab “My notes” put in");
  await takeAll(id);
  const now = await sheetOf(id);
  assert.deepEqual(plain(now.sheets[sid]), was, "his tab as it was");
  assert.deepEqual(plain(now.sheets[now.book.sheets.find((s) => s.name === "My notes").id]), { A1: "Ask Joris about the rent" });
});

test("sent on and on: one copy of a sheet that didn't change, and the one a waiting file went out as is kept", async () => {
  const { id, sid } = await made("Costs sent often", COSTS), dir = path.join(S.dataDir, "artifacts", id, ".sheet-sent"), copies = () => fs.readdirSync(dir).length;
  const first = await exported(id);
  for (let k = 0; k < 9; k++) await exported(id);
  assert.equal(copies(), 1);
  assert.ok((await onHome(inExcel(first, (c) => { c.B5 = { v: 444 }; }), "costs.xlsx")).body.back);
  for (let k = 0; k < 10; k++) { await ops(id, [{ op: "cells.set", sheet: sid, at: "B2", values: [[1001 + k]] }]); await exported(id); }
  assert.ok(copies() <= 9);
  const [b] = await waiting(id);
  assert.equal((await call("GET", `/api/artifacts/${id}/sheet/back/${b.id}`)).body.base.sheets[sid].cells.B2.v, 1000, "as it went out");
  const r = await takeAll(id), now = plain((await sheetOf(id)).sheets[sid]);
  assert.deepEqual([r.cells, r.clash, now.B2, now.B5], [1, [], 1010, 444], "theirs, and none of his");
});

test("the copy it went out as gone: nothing is called theirs, it comes in as a new sheet and says why", async () => {
  const { id, sid } = await made("Costs long ago", COSTS), sent = inExcel(await exported(id), (c) => { c.B5 = { v: 444 }; });
  for (let k = 0; k < 9; k++) { await ops(id, [{ op: "cells.set", sheet: sid, at: "B2", values: [[1001 + k]] }]); await exported(id); }
  const why = "It went out from “Costs long ago”, but the copy of that sheet as it was then isn't kept any more, so what was changed in the file can't be told apart";
  const home = await onHome(sent, "costs.xlsx");
  assert.notEqual(home.body.id, id);
  assert.equal(home.body.notes[0], `${why}. It came in as a new sheet.`);
  // dropped on the sheet itself: asked where it goes, with the reason
  assert.deepEqual((await call("POST", `/api/artifacts/${id}/sheet/import?format=xlsx&name=costs.xlsx&back=1`, sent, true)).body, { notBack: true, why });
  // an agent: a new sheet, nothing put in his
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "back-")), file = path.join(dir, "costs.xlsx");
  fs.writeFileSync(file, sent);
  const r = await importSheet({ call: agentCall, name: "Claude", path: file });
  assert.notEqual(r.id, id);
  assert.ok(sheetImported(r, "link").includes(`${why}. So it is a sheet of its own now: tell the user.`), sheetImported(r, "link"));
  assert.equal((await sheetOf(id)).book.sheets.length, 1);
  assert.deepEqual(await waiting(id), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("what a file has to say otherwise (a formula Excel hasn't got, a long tab name, a long text) isn't a change of theirs, and stays as it is here", async () => {
  const { id, sid } = await made("Costs with a trend", COSTS), long = "x".repeat(33000);
  await ops(id, [{ op: "cells.set", sheet: sid, at: "C1", values: [["Trend", "Rent?", "With VAT", "Long"], ["=SPARKLINE(B2:B5)", '=REGEXMATCH(A2,"Rent")', "=ARRAYFORMULA(B2:B5*1.21)", long]] }, { op: "sheet.add", name: "Costs of the second spot in Leiden 2026" }]);
  const out = await exported(id), was = await sheetOf(id);
  const same = await call("POST", `/api/artifacts/${id}/sheet/import?format=xlsx&name=costs.xlsx&back=1`, inExcel(out, () => {}), true);
  assert.deepEqual([same.body.same, same.body.back, same.body.said], [true, undefined, undefined]);
  const change = inExcel(out, (c) => { c.B5 = { v: 444 }; }), r = await onHome(change, "costs.xlsx");
  assert.deepEqual([r.body.said, r.body.cells], ["a cell changed on “Costs with a trend”", [{ tab: "Costs with a trend", at: "B5", was: "400", now: "444" }]]);
  await takeAll(id);
  const now = await sheetOf(id);
  assert.deepEqual(plain(now.sheets[sid]), { ...plain(was.sheets[sid]), B5: 444 });
  assert.deepEqual(now.book.sheets.map((s) => s.name), was.book.sheets.map((s) => s.name));
  assert.deepEqual(await waiting(id), [], "and it is done with");
  // sent before the sheet kept what went out otherwise: worked out as it comes back
  await ops(id, [{ op: "cells.set", sheet: sid, at: "B5", values: [[400]] }]);
  for (const f of fs.readdirSync(path.join(S.dataDir, "artifacts", id, ".sheet-sent"))) { const p = path.join(S.dataDir, "artifacts", id, ".sheet-sent", f), d = JSON.parse(fs.readFileSync(p, "utf8")); delete d.out; fs.writeFileSync(p, JSON.stringify(d)); }
  assert.deepEqual((await onHome(change, "costs.xlsx")).body.cells, r.body.cells);
});

test("rows they only took out wait to be taken, and one cell taken leaves the rest waiting", async () => {
  const { id, sid } = await made("Costs less", COSTS);
  const out = await exported(id), without = (cells) => { cells.A4 = cells.A5; cells.B4 = cells.B5; delete cells.A5; delete cells.B5; };
  let r = await onHome(inExcel(out, without), "less.xlsx");
  assert.deepEqual([r.body.said, r.body.gone], ["a row taken out on “Costs less”", ["row 4 on “Costs less” (Coffee, 300)"]]);
  assert.equal((await waiting(id)).length, 1); assert.equal((await waiting(id)).length, 1, "and is there the next time too");
  await call("DELETE", `/api/artifacts/${id}/sheet/back/${r.body.back}`);
  r = await onHome(inExcel(out, (c) => { without(c); c.B2 = { v: 1111 }; }), "less.xlsx");
  await takeAll(id, (s, row, col) => row === 1 && col === 1);
  assert.equal((await sheetOf(id)).sheets[sid].cells.B2.v, 1111);
  assert.equal((await waiting(id)).length, 1, "the row still waits");
  await takeAll(id);
  assert.deepEqual(plain((await sheetOf(id)).sheets[sid]), { A1: "Item", B1: "Amount", A2: "Rent", B2: 1111, A3: "Power", B3: 200, A4: "Bread", B4: 400 });
  assert.deepEqual(await waiting(id), []);
});

test("an agent is told each figure as it was, dates as dates, and its edit writes what the file holds: text stays text", async () => {
  const { id, sid } = await made("Costs typed", "Item,Amount,Day\nRent,1000,2026-01-02\nPower,200,2026-01-05\nBread,400,2026-01-08\n");
  const out = await exported(id), r = await onHome(inExcel(out, (c) => {
    for (const col of "ABC") { c[`${col}5`] = c[`${col}4`]; c[`${col}4`] = c[`${col}3`]; }
    c.A3 = { v: "1E5" }; c.B3 = { v: 77 }; c.C3 = { ...c.C2, v: c.C2.v + 1 };
    c.B5 = { v: 444 }; c.C5 = { ...c.C5, v: c.C5.v + 1 }; c.A2 = { v: "=1+2" };
  }), "typed.xlsx");
  const { cells } = (await sheetOf(id)).sheets[sid], day = cells.C2;
  assert.deepEqual(r.body.cells.map((c) => [c.at, c.was, c.now]).sort(), [["A2", "Rent", "=1+2"], ["A3", "empty", "1E5"], ["B3", "empty", "77"], ["B5", "400", "444"], ["C3", "empty", "2026-01-03"], ["C5", "2026-01-08", "2026-01-09"]]);
  await ops(id, r.body.plan);
  const now = (await sheetOf(id)).sheets[sid].cells;
  assert.deepEqual([now.A2.v, now.A2.f, now.A3.v, now.B5.v, now.C3.v, now.C3.fmt, now.C5.v, now.C5.fmt], ["=1+2", undefined, "1E5", 444, day.v + 1, day.fmt, day.v + 7, day.fmt]);
  assert.deepEqual(await waiting(id), []);
});

test("a change that could be on either of two rows is a question: apart, not in the edit, and it waits when the rest is taken", async () => {
  const { id, sid } = await made("Costs twice", "Item,Amount\nMilk,50\nMilk,50\nRent,1000\n");
  const out = await exported(id);
  await ops(id, [{ op: "cells.set", sheet: sid, at: "B2", values: [[52]] }]);
  const r = await onHome(inExcel(out, (c) => { [c.A2, c.A4, c.B2, c.B4] = [c.A4, c.A2, { v: 1100 }, { v: 55 }]; }), "twice.xlsx");
  assert.equal(r.body.apart.length, 1, JSON.stringify(r.body));
  assert.match(r.body.apart[0], /not certain which row here it is, row 2 \(Milk, 52\) or row 3 \(Milk, 50\)$/);
  assert.deepEqual(r.body.plan, [{ op: "cells.set", sheet: "Costs twice", at: "B4", values: [[1100]] }]);
  assert.match(sheetImported({ ...r.body, file: "twice.xlsx" }, "link"), /^Not certain where this goes, so it isn't in the edit below or in Take all\. Ask the user about it, don't guess:\n- On “Costs twice”: Row 4 in their file/m);
  await ops(id, r.body.plan);
  assert.equal((await waiting(id)).length, 1, "the question still waits");
  assert.deepEqual(plain((await sheetOf(id)).sheets[sid]), { A1: "Item", B1: "Amount", A2: "Milk", B2: 52, A3: "Milk", B3: 50, A4: "Rent", B4: 1100 });
});

test("a file they only sorted, and one come back to an emptied sheet, don't say that nothing differs", async () => {
  const { id, sid } = await made("Costs sorted", COSTS), out = await exported(id), drop = (buf) => call("POST", `/api/artifacts/${id}/sheet/import?format=xlsx&name=costs.xlsx&back=1`, buf, true);
  const sorted = inExcel(out, (c) => { for (const col of "AB") [c[`${col}2`], c[`${col}3`], c[`${col}4`], c[`${col}5`]] = [c[`${col}5`], c[`${col}4`], c[`${col}2`], c[`${col}3`]]; });
  assert.deepEqual((await drop(sorted)).body.kept, ["They sorted the rows on “Costs sorted”: the order here stays as it is"]);
  await ops(id, [{ op: "cells.clear", sheet: sid, range: "A1:B5" }]);
  assert.equal((await drop(out)).body.why, "Nothing was changed in it since it went out from “Costs sorted”, which has been emptied since");
  const back = await call("POST", `/api/artifacts/${id}/sheet/import?format=xlsx&name=costs.xlsx&sheet=${sid}`, out, true);
  assert.ok(back.body.sheets?.length, "it can come in again");
});
