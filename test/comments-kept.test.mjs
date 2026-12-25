// What an agent deleted of its own words can be brought back for 30 days, whatever else happens to the comments meanwhile:
// rows put in or sorted in a sheet, a line put in a doc, a version restored, all resolved. (A doc's marks of what was deleted
// stay too: a Word file that comes back asks them.) Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S?.stop(); });
const call = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); const j = await r.json(); assert.ok(r.ok, `${method} ${p}: ${JSON.stringify(j).slice(0, 200)}`); return j; };
const AGENT = { as: "agent", name: "Claude" };
const kept = (id) => JSON.parse(fs.readFileSync(path.join(S.dataDir, "artifacts", id, "comments.json"), "utf8")).removed?.map((r) => JSON.stringify(r)).sort() || [];
const words = async (id) => (await call("GET", `/api/artifacts/${id}/comments`)).threads.map((t) => t.messages.map((m) => m.text).join(" / "));

// A comment of his, and one of the agent's that it deletes. on: where they stand.
async function start(type, fill, on) {
  const { id } = await call("POST", "/api/artifacts", { type, title: "Shop" });
  await fill(id);
  await call("POST", `/api/artifacts/${id}/comments`, { text: "Check this", anchor: on[0] });
  const t = await call("POST", `/api/artifacts/${id}/comments`, { text: "Is it paid?", anchor: on[1], ...AGENT });
  await call("DELETE", `/api/artifacts/${id}/comments/${t.id}/messages/${t.messages[0].id}`, AGENT);
  assert.deepEqual(await words(id), ["Check this"]);
  return { id, was: kept(id), back: async () => { await call("POST", `/api/artifacts/${id}/comments/${t.id}/messages/last/restore`, AGENT); assert.deepEqual((await words(id)).sort(), ["Check this", "Is it paid?"]); } };
}

test("a sheet's rows put in, moved and sorted", async () => {
  const ops = (id, ...list) => call("POST", `/api/artifacts/${id}/sheet/ops`, { ops: list });
  const { id, was, back } = await start("sheet", (id) => ops(id, { op: "cells.set", at: "A1", values: [["Lamps", 12], ["Chairs", 40], ["Doors", 3]] }), [{ sheet: "s1", cell: "A3" }, { sheet: "s1", cell: "A2" }]);
  for (const op of [{ op: "rows.insert", at: 1, count: 2 }, { op: "rows.move", at: 5, count: 1, to: 1 }, { op: "sort", range: "A1:B5", by: [{ col: "A" }], header: false }]) await ops(id, op);
  assert.notEqual((await call("GET", `/api/artifacts/${id}/comments`)).threads[0].anchor.cell, "A3", "his comment went along");
  assert.deepEqual(kept(id), was);
  await back();
});

test("a doc's tab written, put back, and every comment resolved", async () => {
  const put = (id, markdown) => call("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown }), MD = "The lamps come from Delft.\n\nThe chairs cost 900 euro.\n";
  const { id, was, back } = await start("doc", (id) => put(id, MD), [{ tab: "t1", quote: "chairs", before: "The ", after: " cost" }, { tab: "t1", quote: "lamps", before: "The ", after: " come" }]);
  assert.deepEqual(was.map((r) => !!JSON.parse(r).message).sort(), [false, true], "the words for the agent, the marks for a Word file");
  await put(id, `A line on top.\n\n${MD}`);
  assert.deepEqual(kept(id), was, "a line put in above");
  const { versions } = await call("GET", `/api/artifacts/${id}/doc/versions`).then((v) => (Array.isArray(v) ? { versions: v } : v));
  await call("POST", `/api/artifacts/${id}/doc/versions/${versions.at(-1).id}/restore`, {});
  assert.deepEqual(kept(id), was, "an older version put back");
  await call("POST", `/api/artifacts/${id}/comments/resolve-all`, {});
  assert.deepEqual(kept(id), was, "all resolved");
  await back();
});
