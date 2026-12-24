// A page following another writer's change reads only the cells changed since its last read (lib/sheets.mjs read with
// cells), not the whole tab again; when more than cells changed, or it can't be told, it reads the whole tab as before.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";

let s;
before(async () => { s = await startServer({ watch: false }); });
after(() => s.stop());
const call = async (url, body) => { const r = await fetch(s.url + url, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}); const t = await r.text(); return { status: r.status, bytes: t.length, body: JSON.parse(t) }; };
async function sheet(rows = 5000) {
  const a = (await call("/api/artifacts", { type: "sheet", title: "Orders" })).body, at = `/api/artifacts/${a.id}/sheet`;
  const values = [["Order", "Shop", "Amount"], ...Array.from({ length: rows }, (_, i) => [`O-${i + 1}`, i % 2 ? "North" : "South", (i * 7) % 100])];
  await call(`${at}/ops`, { ops: [{ op: "cells.set", at: "A1", values }] });
  return { at, read: (q = "") => call(at + q), post: (ops) => call(`${at}/ops`, { ops, client: "they" }) };
}
// what a page does with the answer: the cells go into the tab it has
const patched = (S, cells) => { const C = { ...S.cells }; for (const [a, c] of Object.entries(cells)) { if (c) C[a] = c; else delete C[a]; } return { ...S, cells: C }; };

test("someone else's change to two cells: the page reads those two, and has the same tab as a whole read", async () => {
  const w = await sheet(), first = await w.read();
  await w.post([{ op: "cells.set", at: "B7", values: [["East"]] }]);
  await w.post([{ op: "cells.clear", range: "C9" }, { op: "cells.set", at: "B7", values: [["West"]] }]);
  const d = await w.read(`?since=${first.body.seq}&sheets=s1&cells=1`), whole = await w.read(`?since=${first.body.seq}&sheets=s1`);
  assert.equal(d.body.delta, true);
  assert.deepEqual(d.body.cells, { s1: { B7: { v: "West" }, C9: null } });
  assert.equal(d.body.seq, first.body.seq + 2);
  assert.ok(d.bytes * 100 < whole.bytes, `${d.bytes} bytes against ${whole.bytes}`);
  assert.deepEqual(patched(first.body.sheets.s1, d.body.cells.s1), whole.body.sheets.s1);
  // nothing since: nothing to read
  assert.deepEqual((await w.read(`?since=${d.body.seq}&sheets=s1&cells=1`)).body.cells, {});
});

test("a chart, rows put in, a long while or a page that doesn't ask: the whole tab, as before", async () => {
  const w = await sheet(50), q = (since) => `?since=${since}&sheets=s1&cells=1`;
  let seq = (await w.read()).body.seq;
  for (const ops of [[{ op: "chart.add", type: "column", range: "B1:C10" }], [{ op: "rows.insert", at: 3 }], [{ op: "cols.resize", at: "A", size: 140 }]]) {
    await w.post([{ op: "cells.set", at: "B2", values: [["x"]] }]);
    await w.post(ops);
    const d = (await w.read(q(seq))).body;
    assert.equal(d.delta, undefined, JSON.stringify(ops));
    assert.ok(d.sheets.s1.cells.A1, "the whole tab");
    seq = d.seq;
  }
  // a hundred writes and more since the last read: too long ago to tell
  for (let i = 0; i < 101; i++) await w.post([{ op: "cells.set", at: "D1", values: [[i]] }]);
  assert.equal((await w.read(q(seq))).body.delta, undefined);
  // asking without cells, or for every tab: the whole of it
  const now = (await w.read()).body.seq;
  await w.post([{ op: "cells.set", at: "D2", values: [[1]] }]);
  assert.equal((await w.read(`?since=${now}&sheets=s1`)).body.delta, undefined);
  assert.equal((await w.read(`?since=${now}&cells=1`)).body.delta, undefined);
  assert.equal((await w.read(q(now))).body.delta, true);
});

test("cells read with since and read=1 that are gone or can't be followed any more: said, not a 500", async () => {
  const w = await sheet(20), first = (await w.read("/values?range=B5:C6")).body;
  // another run of the sheet (or too much changed since): lost
  const lost = await w.read("/values?range=B5:C6&since=zzz:0&read=1");
  assert.equal(lost.status, 200);
  assert.match(lost.body.lost, /too much was changed/);
  assert.deepEqual(lost.body.rows, []);
  // the rows the cells were in, deleted since: gone
  await w.post([{ op: "rows.delete", at: 4, count: 4 }]);
  const gone = await w.read(`/values?range=B5:C6&since=${first.run}:${first.seq}&read=1`);
  assert.equal(gone.status, 200);
  assert.ok(gone.body.gone, JSON.stringify(gone.body).slice(0, 300));
  // still read as usual after
  assert.equal((await w.read("/values?range=A1:A1&read=1")).status, 200);
});
