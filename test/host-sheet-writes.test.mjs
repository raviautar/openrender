// A sheet on the hosted site, where the server that answers a page is seldom the one its agent wrote through (the agent's
// calls have a function of their own): how many writes there were, which cells the last ones changed and whose they are
// goes with the sheet (lib/sheets.mjs, .sheet-history/moves.json), not with one server's memory. Made-up words.
import test from "node:test";
import assert from "node:assert/strict";
import { hosted } from "./fake-supabase.mjs";
import { asRanges } from "../lib/sheets.mjs";

process.env.OPENRENDER_FSYNC ??= "0";
const setup = async (t) => {
  const w = hosted(t), A = w.host(), B = w.newHost(), ann = w.person("ann"), id = await ann.make("sheet"), at = `/api/artifacts/${id}/sheet`;
  const ops = async (list, { host = A, ...more } = {}) => { const r = await ann.call("POST", `${at}/ops`, { ops: list, ...more }, host); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
  const read = async (q, host) => (await ann.call("GET", `${at}${q}`, null, host)).body;
  return { w, A, B, ann, id, at, ops, read };
};
const cells = (at, values) => [{ op: "cells.set", at, values }];

test("the count of writes is the same on every server, also when the old versions have gone to the bucket", async (t) => {
  const { w, ann, id, at, B, ops, read } = await setup(t);
  const rows = Array.from({ length: 4000 }, (_, i) => [`2026-01-${1 + (i % 28)}`, "bread and butter", "North", i, i % 9]);
  await ops(cells("A1", rows), { client: "page" });
  const aside = () => Object.keys(w.row(id).content.blobs).some((x) => x.startsWith(".sheet-history/"));
  for (let k = 0; k < 9 && !aside(); k++) {
    const versions = await read("/versions");
    assert.equal((await ann.call("POST", `${at}/versions/${versions.at(-1).id}/restore`, {})).status, 200);
    if (!aside()) await ops(cells("G1", [[k]]), { client: "page" });
  }
  assert.ok(aside(), "no version went to the bucket: the test needs more of them");
  const here = await read("?sheets=-"), there = await read("?sheets=-", B);
  assert.ok(here.seq > 1);
  assert.deepEqual([there.seq, there.run, there.moves.length], [here.seq, here.run, here.moves.length]);
});

test("a page reads just the cells an agent changed through another server", async (t) => {
  const { B, ops, read } = await setup(t);
  await ops(cells("A1", [["Item", "Cost"], ["Seeds", 4], ["Compost", 6]]), { client: "page" });
  const was = await read("");
  await ops(cells("B3", [[7]]), { host: B, as: "agent", name: "Claude" });
  await ops(cells("A4", [["Netting", 12]]), { host: B, as: "agent", name: "Claude" });
  const now = await read(`?since=${was.seq}&sheets=${was.book.sheets[0].id}&cells=1`);
  assert.equal(now.delta, true, JSON.stringify(now).slice(0, 200));
  assert.equal(now.seq, was.seq + 2);
  assert.deepEqual(Object.keys(now.cells[was.book.sheets[0].id]).sort(), ["A4", "B3", "B4"]);
  // a tab put in is more than cells: the whole of what was asked for
  await ops([{ op: "sheet.add", name: "Notes" }], { host: B, as: "agent", name: "Claude" });
  assert.notEqual((await read(`?since=${was.seq}&sheets=${was.book.sheets[0].id}&cells=1`)).delta, true);
});

test("a sheet's file written whole, or put back, is read whole by the page that had it open", async (t) => {
  const { A, B, ann, id, ops, read } = await setup(t);
  await ops(cells("A1", [["Item", "Cost"], ["Seeds", 1100]]), { client: "page" });
  const was = await read(""), sid = was.book.sheets[0].id, file = `/api/artifacts/${id}/files/project/sheets/${sid}.json`;
  const since = (d, host) => read(`?since=${d.seq}&sheets=${sid}&cells=1`, host);
  const text = JSON.stringify({ ...was.sheets[sid], cells: { ...was.sheets[sid].cells, B2: { v: 5555 } } });
  assert.equal((await ann.call("PUT", `${file}?as=agent&name=Claude`, Buffer.from(text), B)).status, 200);
  for (const host of [A, B]) {
    const now = await since(was, host);
    assert.notEqual(now.delta, true, JSON.stringify(now).slice(0, 200));
    assert.equal(now.sheets[sid].cells.B2.v, 5555);
    assert.equal(now.seq, was.seq + 1);
  }
  // the edits after it are told as cells again
  const then = await read("");
  await ops(cells("B2", [[6000]]), { host: B, as: "agent", name: "Claude" });
  const last = await since(then);
  assert.equal(last.delta, true);
  assert.equal(last.cells[sid].B2.v, 6000);
});

test("a person is told that they wrote over a cell their agent had just filled through another server", async (t) => {
  const { B, ops, read } = await setup(t);
  await ops(cells("A1", [["Item", "Cost"], ["Seeds", 4]]), { client: "page" });
  const was = await read("");
  await ops(cells("B2", [[99]]), { host: B, as: "agent", name: "Claude" });
  const r = await ops(cells("B2", [[5]]), { client: "page", on: { seq: was.seq, run: was.run, by: ["page"] } });
  assert.equal(r.over?.length, 1, JSON.stringify(r));
  assert.deepEqual([r.over[0].cell, r.over[0].by, r.over[0].was, r.over[0].agent], ["B2", "Claude", "99", true]);
});

test("cells as ranges: a block is one, runs apart are apart, and nothing is added or lost", () => {
  const block = ["A2", "A3", "A4", "B2", "B3", "B4", "C2", "C3", "C4"];
  assert.deepEqual(asRanges(block), ["A2:C4"]);
  assert.deepEqual(asRanges(["B2"]), ["B2"]);
  assert.deepEqual(asRanges(["A1", "A3", "B1", "D1"]).sort(), ["A1:B1", "A3", "D1"]);
  assert.deepEqual(asRanges([]), []);
});
