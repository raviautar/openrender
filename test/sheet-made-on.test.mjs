// The server's list of who moved which rows (lib/sheets.mjs): long ones, and requests whose word on what they were made on
// makes no sense. A page gets its answer, and the server goes on.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";

let s;
before(async () => { s = await startServer({ watch: false }); });
after(() => s.stop());
const call = async (url, body) => { const r = await fetch(s.url + url, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}); return { status: r.status, body: await r.json() }; };
async function sheet(values) {
  const a = (await call("/api/artifacts", { type: "sheet", title: "T" })).body, at = `/api/artifacts/${a.id}/sheet`;
  await call(`${at}/ops`, { ops: [{ op: "cells.set", at: "A1", values }] });
  const read = async (q = "") => (await call(at + q)).body, d = await read();
  return { at, read, on: { seq: d.seq, run: d.run, by: ["me"] }, post: (body) => call(`${at}/ops`, body) };
}
const set = (at, v) => ({ op: "cells.set", sheet: "s1", at, values: [[v]] });

test("hundreds of rows put in at once are known as moves, also when they are in all places", async () => {
  for (const ops of [Array.from({ length: 1200 }, () => ({ op: "rows.insert", at: 1 })), Array.from({ length: 1200 }, (_, i) => ({ op: "rows.insert", at: i % 2 ? 1 : 2 + i }))]) {
    const w = await sheet([["a"], ["b"]]);
    assert.equal((await w.post({ ops, client: "they" })).status, 200);
    assert.equal((await w.post({ ops: [set("B2", "for b")], client: "me", on: w.on })).status, 200);
    const c = (await w.read()).sheets.s1.cells, [k] = Object.entries(c).find(([, x]) => x.v === "for b");
    assert.equal(c[k.replace("B", "A")]?.v, "b");
  }
});

test("a list of moves cut short says from where, and an edit from before it is refused, not guessed", async () => {
  const w = await sheet([["a"], ["b"]]);
  for (let i = 0; i < 3; i++) await w.post({ ops: Array.from({ length: 600 }, (_, k) => ({ op: "rows.insert", at: k % 2 ? 1 : 2 + k })), client: "they" });
  const d = await w.read();
  assert.ok(d.from > w.on.seq);
  const r = await w.post({ ops: [set("B2", "for b")], client: "me", on: w.on });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /too much was changed/);
  assert.ok((await w.read(`?since=${d.seq - 1}`)).moves.every((m) => m.seq === d.seq));
});

test("a request whose ops, parts or word on what it was made on make no sense is refused at once, and the sheet stays as it is", async () => {
  const w = await sheet([["a"], ["b"], ["c"]]), prev = "earlier-01";
  await w.post({ ops: [{ op: "rows.insert", at: 1 }], client: "they" });
  await w.post({ ops: [{ op: "rows.insert", at: 1 }], client: "me", batch: prev, on: w.on });
  const was = JSON.stringify((await w.read()).sheets), on = w.on, t = Date.now();
  const bad = [
    { ops: [{ op: "rows.insert", sheet: "s1", at: 1, count: 1e9 }], on }, { ops: [{ op: "undo.shift", sheet: "s1", axis: "rows", at: "x", count: "y" }], on }, { ops: [null], on }, { ops: ["x"], on },
    { ops: [{ op: "sort", sheet: "s1", at: 0, c1: 0, c2: 1e6, order: [1, 0] }], on }, { ops: [{ op: "undo.sort", sheet: "s1", at: 0, c1: 0, c2: 1e9, order: [1, 0] }], on },
    { ops: [{ op: "sort", sheet: "s1", at: 0, c1: 0, c2: 1, order: [0, 0] }], on }, { ops: [{ op: "sort", sheet: "s1", range: "A1:B3", by: [null] }], on }, { ops: [{ op: "cells.put", sheet: "s1", cells: 4 }, { op: "nope" }], on },
    { batches: [{ id: "short-0001", ops: [set("A1", "x"), { op: "nope" }], parts: [{ id: "short-0002", n: 1 }], on }] },
  ];
  for (const b of bad) { const r = await w.post({ client: "me", ...b }); assert.equal(r.status, 400, `${JSON.stringify(b).slice(0, 120)}: ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`); }
  assert.equal(JSON.stringify((await w.read()).sheets), was);
  // what it says its earlier edit moved: what can't be so is left out
  for (const also of [null, 3, [null], [{ sheet: "s1", axis: "rows", at: -5, count: -1e9 }], [{ sheet: "s1", at: 0, count: 2, c1: 0, c2: 1e9, order: [1, 0] }], [{ sheet: "s1", at: 0, count: 2, c1: 9, c2: 1, order: [1, 0] }]]) {
    const r = await w.post({ ops: [set("D1", "x")], client: "me", on: { ...on, by: [7, null, "me"], also: { [prev]: also } } });
    assert.ok(r.status < 500, JSON.stringify(also));
  }
  assert.ok(Date.now() - t < 5000, `${Date.now() - t} ms`);
});
