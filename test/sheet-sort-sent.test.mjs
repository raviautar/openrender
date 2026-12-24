// A sort sent as ops (an agent's edit_sheet, a page from before the page planned its sorts) that would change what a
// formula shows is refused on the server, as the page refuses it (lib/sheets.mjs, viewer/sheet-sort.js valueChanges).
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S?.stop(); });
const api = async (method, p, body) => {
  const r = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(j?.error || r.status), { status: r.status });
  return j;
};
const sheet = async (values) => { const a = await api("POST", "/api/artifacts", { type: "sheet", title: "Stock" }); await api("POST", `/api/artifacts/${a.id}/sheet/ops`, { as: "agent", ops: [{ op: "cells.set", at: "A1", values }] }); return a.id; };
const cells = async (id) => (await api("GET", `/api/artifacts/${id}/sheet`)).sheets.s1.cells;

test("a sort that moves a row into or out of what a total reads is refused, by an agent or an old page, and says which total and how", async () => {
  const id = await sheet([["Item", "Qty"], ["Pens", 59], ["Pads", 36], ["Ink", 4], ["Wire", 20], ["Total", "=SUM(B2:B4)"]]);
  for (const as of ["agent", undefined]) {
    const e = await api("POST", `/api/artifacts/${id}/sheet/ops`, { ...(as ? { as } : {}), ops: [{ op: "sort", range: "A1:B5", header: true, by: [{ col: "B", desc: true }] }] }).catch((x) => x);
    assert.equal(e.status, 400);
    assert.equal(e.message, "Not sorted: it would change “Total” (B6) from 99 to 115: rows would move into or out of what its formula reads. Sort only the rows it reads, or the rows above or under it on their own");
  }
  const c = await cells(id);
  assert.deepEqual(["A2", "A3", "A4", "A5"].map((k) => c[k].v), ["Pens", "Pads", "Ink", "Wire"]);
  // the rows it reads, on their own: sorted, the total the same
  await api("POST", `/api/artifacts/${id}/sheet/ops`, { as: "agent", ops: [{ op: "sort", range: "A1:B4", header: true, by: [{ col: "B" }] }] });
  const d = await cells(id);
  assert.deepEqual(["A2", "A3", "A4", "A5"].map((k) => d[k].v), ["Ink", "Pads", "Pens", "Wire"]);
});

test("a formula that changes by itself (RAND, NOW) doesn't stop a sort", async () => {
  const id = await sheet([["Item", "Qty", "Pick"], ["Pens", 59, "=RAND()"], ["Pads", 36, "=RAND()"], ["Ink", 4, "=NOW()"]]);
  await api("POST", `/api/artifacts/${id}/sheet/ops`, { as: "agent", ops: [{ op: "sort", range: "A1:C4", header: true, by: [{ col: "B" }] }] });
  const c = await cells(id);
  assert.deepEqual(["A2", "A3", "A4"].map((k) => c[k].v), ["Ink", "Pads", "Pens"]);
});

test("a sort that would change a total is refused also with other ops in the same call, and none of them is done", async () => {
  const id = await sheet([["Item", "Qty"], ["Pens", 59], ["Pads", 36], ["Ink", 4], ["Wire", 20], ["Total", "=SUM(B2:B4)"]]);
  const sort = { op: "sort", range: "A1:B5", header: true, by: [{ col: "B", desc: true }] };
  for (const ops of [[{ op: "cells.set", at: "D1", values: [["note"]] }, sort], [sort, { op: "cells.set", at: "D1", values: [["note"]] }]]) {
    const e = await api("POST", `/api/artifacts/${id}/sheet/ops`, { as: "agent", ops }).catch((x) => x);
    assert.equal(e.status, 400);
    assert.match(e.message, /^Not sorted: it would change “Total” \(B6\) from 99 to 115/);
  }
  const c = await cells(id);
  assert.deepEqual(["A2", "A3", "A4", "A5"].map((k) => c[k].v), ["Pens", "Pads", "Ink", "Wire"]);
  assert.equal(c.D1, undefined);
  // the ops before it count: Wire put out of the sort's way first, then the sort of the rows the total reads goes
  await api("POST", `/api/artifacts/${id}/sheet/ops`, { as: "agent", ops: [{ op: "cells.set", at: "D1", values: [["note"]] }, { op: "sort", range: "A1:B4", header: true, by: [{ col: "B" }] }] });
  const d = await cells(id);
  assert.deepEqual(["A2", "A3", "A4", "A5", "D1"].map((k) => d[k].v), ["Ink", "Pads", "Pens", "Wire", "note"]);
  // a value written in the same call that the sort then moves into the total's rows is tried as it will stand
  const e = await api("POST", `/api/artifacts/${id}/sheet/ops`, { as: "agent", ops: [{ op: "cells.set", at: "B5", values: [[100]] }, sort] }).catch((x) => x);
  assert.equal(e.status, 400);
  assert.match(e.message, /^Not sorted: it would change “Total” \(B6\)/);
});
