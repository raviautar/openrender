// The hosted site: a Word or Excel file sent from a render and come back, brought in on Your renders or by an agent
// (POST /api/artifacts/import), on an instance that has never loaded that render. It goes onto that render, and what
// came back is in the row: another instance sees it. Made-up content (test/fake-supabase.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { hosted as setup } from "./fake-supabase.mjs";
import { inWord, MD } from "./fixtures/in-word.mjs";
import { bookkeeper } from "./fixtures/bookkeeper.mjs";
import { readXlsx, xlsx } from "../lib/xlsx.mjs";
import { readBack } from "../lib/xlsx-back.mjs";
import { readZip, zip } from "../lib/zip.mjs";

test("hosted: a doc's Word file come back, brought in on another instance, lands on the doc and is kept in its row", async (t) => {
  const w = setup(t), ann = w.person("ann");
  const id = await ann.doc("Second spot", MD);
  const out = (await ann.call("GET", `/api/artifacts/${id}/doc/export?format=docx`)).body;
  assert.ok(Buffer.isBuffer(out), "the Word file");
  const rev = w.row(id).rev, count = (await ann.call("GET", "/api/artifacts")).body.length;
  const r = await ann.call("POST", "/api/artifacts/import?file=plan-mila.docx&mid=home-drop-0001", inWord(out), w.newHost());
  assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
  assert.deepEqual([r.body.id, r.body.back, r.body.suggestions, r.body.comments], [id, true, 1, 1], "onto the doc, not a new one");
  assert.ok(w.row(id).rev > rev, "saved in its row");
  assert.equal((await ann.call("GET", "/api/artifacts")).body.length, count, "no second doc");
  const sg = (await ann.call("GET", `/api/artifacts/${id}/doc/suggestions`, null, w.newHost())).body;
  assert.equal((sg.items || sg).length, 1, "a third instance has the suggestion");
  // new=1: a doc of its own all the same
  const fresh = await ann.call("POST", "/api/artifacts/import?file=plan-mila.docx&mid=home-drop-0002&new=1", inWord(out), w.newHost());
  assert.notEqual(fresh.body.id, id);
});

test("hosted: a sheet's Excel file come back, brought in on another instance, waits beside the sheet in its row", async (t) => {
  const w = setup(t), ann = w.person("ann");
  const made = await ann.call("POST", `/api/artifacts/import?file=bank.csv&title=Bank`, Buffer.from("Date,Counterparty,Amount,Category\n2026-01-02,CardPay BV,512.40,Sales\n2026-01-02,Bakkerij Korenaar,-164.20,Bakery\n2026-01-05,Energie Samen,-612.40,Energy\n2026-01-08,Koffiebranderij Noord,-268.14,Coffee\n"));
  const id = made.body.id;
  const sent = (await ann.call("GET", `/api/artifacts/${id}/sheet/export?format=xlsx`)).body;
  const rev = w.row(id).rev;
  const r = await ann.call("POST", "/api/artifacts/import?file=bank-mira.xlsx", bookkeeper(sent), w.newHost());
  assert.equal(r.body.id, id, JSON.stringify(r.body).slice(0, 300));
  assert.ok(r.body.back);
  assert.ok(w.row(id).rev > rev, "saved in its row");
  assert.equal((await ann.call("GET", `/api/artifacts/${id}/sheet/back`, null, w.newHost())).body.length, 1, "a third instance has it waiting");
});

test("hosted: a sheet sent as Excel keeps one copy of itself as it went out, also when something else is saved in the same moment; many go to the bucket and come down only for what reads them", async (t) => {
  const w = setup(t), ann = w.person("ann");
  const id = (await ann.call("POST", "/api/artifacts/import?file=bank.csv&title=Bank", Buffer.from("Date,Counterparty,Amount\n2026-01-02,CardPay BV,512.40\n2026-01-02,Bakkerij Korenaar,-164.20\n"))).body.id;
  const A = w.newHost(), B = w.newHost(), sheet = `/api/artifacts/${id}/sheet`, set = (at, v, host) => ann.call("POST", `${sheet}/ops`, { ops: [{ op: "cells.set", at, values: [[v]] }] }, host);
  const out = (host) => ann.call("GET", `${sheet}/export?format=xlsx`, null, host), kept = () => ["files", "blobs"].map((k) => Object.keys(w.row(id).content[k]).filter((f) => f.startsWith(".sheet-sent/")).length);
  await ann.call("GET", sheet, null, A);
  // a save at another instance between this one's read of the row and its write
  let once = true;
  w.db.H.before = async (q) => { if (once && q.op === "update" && q.values?.content) { once = false; assert.equal((await set("D1", "note", B)).status, 200); } return null; };
  const sent = (await out(A)).body;
  w.db.H.before = null;
  assert.ok(!once, "it did happen");
  assert.deepEqual(kept(), [1, 0], "the copy is in the row");
  const rev = w.row(id).rev;
  await out(A); await out(B);
  assert.equal(w.row(id).rev, rev, "sent again as it was: nothing written");
  await set("C2", 515.4, B);
  const f = readXlsx(sent), b = readBack(sent);
  f.sheets[f.book.sheets[0].id].cells.C3 = { v: -146.2 };
  const r = await ann.call("POST", "/api/artifacts/import?file=bank.xlsx", xlsx(f, { source: { id: b.source, sent: b.sent } }), B);
  assert.deepEqual(r.body.cells, [{ tab: "Bank", at: "C3", was: "-164.20", now: "-146.2" }], "hers, and not his since");

  // copies past what a row carries: in the bucket, and there for the page that looks at the file come back
  await ann.call("POST", `${sheet}/ops`, { ops: [{ op: "cells.set", at: "F1", values: Array.from({ length: 60 }, (_, i) => [`${i} ${"long text ".repeat(1500)}`]) }] }, B);
  for (let k = 0; k < 3; k++) { await set("C2", 600 + k, B); assert.equal((await out(B)).status, 200); }
  assert.deepEqual(kept().map((n) => n > 0), [false, true], "in the bucket");
  const C = w.newHost();
  const [one] = (await ann.call("GET", `${sheet}/back`, null, C)).body;
  assert.equal((await ann.call("GET", `${sheet}/back/${one.id}`, null, C)).body.base.sheets[f.book.sheets[0].id].cells.C2.v, 512.4, "as it went out");
  const before = w.row(id).rev;
  await out(C);
  assert.equal(w.row(id).rev, before, "and an instance that never had it knows the last copy is the same");
});

test("hosted: a doc sent as Word keeps the last eight copies, whatever instance sent them; an ordinary save brings none of them down, and sent again as it was nothing is written", async (t) => {
  const w = setup(t), ann = w.person("ann"), id = await ann.doc("Second spot", MD), tab = `/api/artifacts/${id}/doc/tabs/t1`;
  const write = async (line, host) => { const d = (await ann.call("GET", tab, null, host)).body; assert.equal((await ann.call("PUT", tab, { markdown: `${d.markdown}\n${line}\n`, base: d.hash }, host)).status, 200); };
  const send = async (host) => (await ann.call("GET", `/api/artifacts/${id}/doc/export?format=docx`, null, host)).body;
  const kept = (kind) => ["files", "blobs"].flatMap((k) => Object.keys(w.row(id).content[k])).filter((f) => f.startsWith("doc/.sent-history/") && f.endsWith(kind)).map((f) => f.split("/").pop().split(".")[0]).sort();
  const sent = [];
  for (let k = 0; k < 11; k++) { await write(`Line ${k}.`, w.newHost()); sent.push(await send(w.newHost())); }
  assert.equal(kept(".docx").length, 8);
  assert.deepEqual(kept(".docx"), kept(".json"));
  assert.equal([...w.db.files.keys()].length, 8, "and no more than those in the bucket");
  const rev = w.row(id).rev;
  await send(w.newHost());
  assert.equal(w.row(id).rev, rev, "sent again as it was: nothing written");
  let down = 0;
  w.db.H.before = (q) => { if (q.op === "download") down++; return null; };
  await write("One more.", w.newHost());
  assert.equal(down, 0, "an ordinary save needs none of them");
  w.db.H.before = null;
  assert.equal(kept(".docx").length, 8, "and keeps them all");
  // two of those sent come back, changed without tracking: the ninth is still known, the first of all isn't
  const inIt = (buf) => { const files = readZip(buf), d = files.find((f) => f.name === "word/document.xml"), x = d.data.toString("utf8"); d.data = Buffer.from(x.replace("a discount on drills", "a big discount on drills")); assert.notEqual(d.data.toString("utf8"), x); return zip(files); };
  const back = async (buf, host) => (await ann.call("POST", "/api/artifacts/import?file=plan.docx", inIt(buf), host)).body;
  const r = await back(sent[8], w.newHost());
  assert.deepEqual([r.id, r.back, r.suggestions, r.untracked], [id, true, 1, 1], JSON.stringify(r).slice(0, 300));
  assert.notEqual((await back(sent[0], w.newHost())).id, id, "a new doc to compare");
});

test("hosted: a file naming somebody else's render comes in as a new one of the person's own", async (t) => {
  const w = setup(t), ann = w.person("ann"), bo = w.person("bo");
  const id = await ann.doc("Second spot", MD);
  const out = (await ann.call("GET", `/api/artifacts/${id}/doc/export?format=docx`)).body;
  const rev = w.row(id).rev;
  const r = await bo.call("POST", "/api/artifacts/import?file=plan.docx", inWord(out), w.newHost());
  assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
  assert.notEqual(r.body.id, id);
  assert.equal(w.row(id).rev, rev, "hers untouched");
});

test("hosted: a render's read says the row's time when it is later, so an open page takes up an agent's suggestion", async (t) => {
  const w = setup(t), ann = w.person("ann");
  const id = await ann.doc("Second spot", MD);
  const at0 = (await ann.call("GET", `/api/artifacts/${id}`)).body.updatedAt;
  const rev = w.row(id).rev;
  const s = await ann.call("POST", `/api/artifacts/${id}/doc/tabs/t1/edits`, { edits: [{ find: "on drills.", replace: "on drills and saws." }], suggest: true, as: "agent", name: "Claude" });
  assert.equal(s.status, 200, JSON.stringify(s.body).slice(0, 300));
  assert.ok(w.row(id).rev > rev, "the suggestion is in the row");
  assert.equal((await ann.call("GET", `/api/artifacts/${id}`)).body.updatedAt, at0, "the app's own time doesn't move for a suggestion");
  // the row's time is later (the database moves it for any change to the files; the fake's clock runs behind)
  const later = new Date(Date.parse(at0) + 60000).toISOString();
  w.row(id).updated_at = later;
  assert.equal((await ann.call("GET", `/api/artifacts/${id}`)).body.updatedAt, later, "the row's time");
  assert.equal((await ann.call("GET", `/api/artifacts/${id}`, null, w.newHost())).body.updatedAt, later, "on another instance too");
  // an earlier row time leaves the app's
  w.row(id).updated_at = "2020-01-01T00:00:00.000Z";
  assert.equal((await ann.call("GET", `/api/artifacts/${id}`)).body.updatedAt, at0);
});
