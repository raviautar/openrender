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
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });
const call = async (method, p, body, raw) => { const r = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": raw ? "application/octet-stream" : "application/json" }, body: body == null ? undefined : raw ? body : JSON.stringify(body) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { status: r.status, body: j }; };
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
  assert.deepEqual(r.body.cells.filter((c) => c.at[0] !== "E").map((c) => [c.at, c.was, c.now]).sort(), [["C3", "-164.2", "-146.2"], ["D5", "Coffee", "Coffee beans"]].sort(), "her two figures, not his 515.40 since");
  assert.deepEqual(r.body.cells.filter((c) => c.at[0] === "E").map((c) => c.now), ["VAT code", "H", "L", "H", "L"], "and her column, where it goes");
  // what an agent is handed, to take all of it when the user says so: edit_sheet's own ops
  assert.deepEqual(r.body.plan.filter((o) => o.at === "C3" || o.at === "E1"), [{ op: "cells.set", sheet: "Sheet1", at: "C3", values: [[-146.2]] }, { op: "cells.set", sheet: "Sheet1", at: "E1", values: [["VAT code"], ["H"], ["L"], ["H"], ["L"]] }], "her column as one write");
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
  const agentCall = async (method, p, body, type) => { const r = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) }); const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };
  const list0 = (await call("GET", "/api/artifacts")).body.length;
  const r = await importSheet({ call: agentCall, name: "Claude", path: file });
  const said = sheetImported(r, "link");
  assert.equal((await call("GET", "/api/artifacts")).body.length, list0, "no new sheet");
  assert.match(said, new RegExp(`^It came back onto "Café bank 2" \\(${made.body.id}\\), the sheet it was sent from, as Mira Smit's changes`));
  assert.match(said, /^- C3 on “Sheet1”: -164\.2 → -146\.2$/m);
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
