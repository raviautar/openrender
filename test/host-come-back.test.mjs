// The hosted site: a Word or Excel file sent from a render and come back, brought in on Your renders or by an agent
// (POST /api/artifacts/import), on an instance that has never loaded that render. It goes onto that render, and what
// came back is in the row: another instance sees it. Made-up content (test/fake-supabase.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { hosted as setup } from "./fake-supabase.mjs";
import { inWord, MD } from "./fixtures/in-word.mjs";
import { bookkeeper } from "./fixtures/bookkeeper.mjs";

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
