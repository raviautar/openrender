// A comment on a table's row in a doc. Round 10's walk: "Comments go on words in paragraphs, headings and lists", and
// a drag across a row selects one cell, so a remark about a row went on the paragraph under the table instead.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { parseDoc } from "../viewer/doc-md.js";
import { anchorSpan, locateSpan } from "../viewer/doc-edits.js";
import { makeTools } from "../mcp/tools.mjs";

const MD = "# Statuses\n\n| Status | Who | Next |\n| --- | --- | --- |\n| Received | Mechanic | On the stand |\n| Waiting for parts | Mechanic | On the stand |\n| Ready | Mechanic | Collect |\n";

test("a row's comment holds its words and is found again after the row moves or one of its cells changes", () => {
  const blocks = parseDoc(MD), ti = blocks.findIndex((b) => b.type === "table");
  const an = anchorSpan(blocks, ti, 2, ti, 2);
  assert.equal(an.quote, "Waiting for parts · Mechanic · On the stand");
  assert.deepEqual(an.art, { type: "table", row: 2 });
  assert.equal(an.under, "Statuses");
  assert.deepEqual(locateSpan(blocks, an), { bi: ti, start: 2, bi2: ti, end: 2, art: true, row: 2, score: locateSpan(blocks, an).score });
  // A row put in above it, and a cell of it changed: it's still that row.
  const moved = parseDoc(MD.replace("| Received |", "| Booked | Owner | Drop off |\n| Received |").replace("| Waiting for parts | Mechanic | On the stand |", "| Waiting for parts | Mechanic | On the stand, then ready |"));
  assert.equal(locateSpan(moved, an).row, 3);
  // Gone: no row like it.
  assert.equal(locateSpan(parseDoc(MD.replace(/\| Waiting for parts.*\n/, "")), an), null);
});

let S, T;
before(async () => { S = await startServer({ watch: false }); });
after(() => S.stop());
const j = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); const v = await r.json(); if (!r.ok) throw new Error(v.error); return v; };

test("the server keeps a row's comment, an agent is told it is on a table's row, and the Word file says it couldn't take it", async () => {
  const { id } = await j("POST", "/api/artifacts", { type: "doc", title: "Statuses" });
  await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: MD });
  const blocks = parseDoc(MD), ti = blocks.findIndex((b) => b.type === "table");
  await j("POST", `/api/artifacts/${id}/comments`, { text: "Parts take a week here.", anchor: { tab: "t1", ...anchorSpan(blocks, ti, 2, ti, 2) }, page: "t1" });
  const kept = (await j("GET", `/api/artifacts/${id}/comments`)).threads[0].anchor;
  assert.deepEqual(kept.art, { type: "table", row: 2 });
  const client = { async call(method, p, body) { return j(method, p, body); } };
  T = makeTools({ client, link: (p) => p, agent: () => "Helper" });
  const list = JSON.parse(await T.call("list_comments", { id }));
  assert.equal(list[0].anchor.on, "a table's row");
  assert.equal(list[0].anchor.quote, "Waiting for parts · Mechanic · On the stand");
  assert.equal(list[0].anchor.section, "Statuses");
  const r = await fetch(`${S.url}/api/artifacts/${id}/doc/export?format=docx`);
  assert.equal(r.status, 200);
  assert.match(decodeURIComponent(r.headers.get("x-openrender-left-out") || ""), /A comment on a table's row/);
  assert.doesNotMatch(decodeURIComponent(r.headers.get("x-openrender-left-out") || ""), /no longer in the doc/);
});
