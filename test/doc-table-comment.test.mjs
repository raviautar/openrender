// A comment on a table's row in a doc, and on words in one of its cells. Round 10's walk: "Comments go on words in
// paragraphs, headings and lists", and a drag across a row selects one cell, so a remark about a row went on the
// paragraph under the table instead. Round 12 (beside Claude Artifacts): a word in a cell is commented on that word.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { parseDoc } from "../viewer/doc-md.js";
import { anchorSpan, anchorAt, locateSpan } from "../viewer/doc-edits.js";
import { anchorCell } from "../viewer/doc-art-edits.js";
import { unzipStored } from "../lib/zip.mjs";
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

test("the server keeps a row's comment, an agent is told it is on a table's row, and Word has it on the row", async () => {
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
  assert.equal(r.headers.get("x-openrender-left-out"), null);
  const files = ((z) => ({ get: (n) => z[n]?.toString("utf8") }))(unzipStored(Buffer.from(await r.arrayBuffer())));
  assert.match(files.get("word/comments.xml"), /Parts take a week here\./);
  // From the row's first cell to its last: the start before "Waiting for parts", the end after "On the stand".
  const row = files.get("word/document.xml").split("<w:tr>")[3];
  assert.match(row, /<w:commentRangeStart w:id="0"\/>.*Waiting for parts.*On the stand.*<w:commentRangeEnd w:id="0"\/>/s);
});

const sel = (md) => { const blocks = parseDoc(md); return { blocks, ti: blocks.findIndex((b) => b.type === "table") }; };

test("words in a cell: the comment is on those words, found again when the row moves, and not on the same word in another row", () => {
  const { blocks, ti } = sel(MD);
  // "parts" in "Waiting for parts" (row 2, column 0)
  const an = anchorCell(blocks, ti, 2, 0, 12, 17);
  assert.equal(an.quote, "parts");
  assert.deepEqual([an.before, an.after, an.art], ["Waiting for ", "", { type: "table", row: 2, col: 0 }]);
  const at = locateSpan(blocks, an);
  assert.deepEqual([at.bi, at.row, at.cell, at.cs, at.ce], [ti, 2, [2, 0], 12, 17]);
  assert.deepEqual(anchorAt(blocks, at), an, "saved again as the same words");
  // A row put in above, and words added after them in the cell: still those words.
  const moved = sel(MD.replace("| Received |", "| Booked | Owner | Drop off |\n| Received |").replace("Waiting for parts |", "Waiting for parts, ordered |"));
  const now = locateSpan(moved.blocks, an);
  assert.deepEqual([now.row, now.cell, now.cs, now.ce], [3, [3, 0], 12, 17]);
  // "Mechanic" is in every row: the one in its own row.
  const m = anchorCell(blocks, ti, 3, 1, 0, 8);
  assert.deepEqual(locateSpan(blocks, m).cell, [3, 1]);
  // Its row gone: not another row's "Mechanic".
  assert.equal(locateSpan(parseDoc(MD.replace(/\| Ready.*\n/, "")), m), null);
});

test("words in a cell: kept by the server with their column, said to an agent as words in a cell, and in Word on those words", async () => {
  const { id } = await j("POST", "/api/artifacts", { type: "doc", title: "Cells" });
  await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: MD });
  const { blocks, ti } = sel(MD);
  await j("POST", `/api/artifacts/${id}/comments`, { text: "Which parts?", anchor: { tab: "t1", ...anchorCell(blocks, ti, 2, 0, 12, 17) }, page: "t1" });
  const kept = (await j("GET", `/api/artifacts/${id}/comments`)).threads[0].anchor;
  assert.deepEqual([kept.quote, kept.before, kept.art], ["parts", "Waiting for ", { type: "table", row: 2, col: 0 }]);
  const list = JSON.parse(await T.call("list_comments", { id }));
  assert.deepEqual([list[0].anchor.on, list[0].anchor.quote, list[0].anchor.before], ["words in a table's cell", "parts", "Waiting for "]);
  const r = await fetch(`${S.url}/api/artifacts/${id}/doc/export?format=docx`);
  const files = ((z) => ({ get: (n) => z[n]?.toString("utf8") }))(unzipStored(Buffer.from(await r.arrayBuffer())));
  assert.match(files.get("word/comments.xml"), /Which parts\?/);
  assert.match(files.get("word/document.xml"), /Waiting for <\/w:t><\/w:r><w:commentRangeStart w:id="0"\/><w:r>.*?parts<\/w:t><\/w:r><w:commentRangeEnd w:id="0"\/>/s);
});

test("an agent's comment on words in a table's cell goes on them there; words in many cells are asked about", async () => {
  const { id } = await j("POST", "/api/artifacts", { type: "doc", title: "Agent cells" });
  await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: MD });
  await T.call("add_comment", { id, on: { quote: "for parts" }, text: "Which parts?" });
  const kept = (await j("GET", `/api/artifacts/${id}/comments`)).threads[0].anchor;
  assert.deepEqual([kept.quote, kept.before, kept.art], ["for parts", "Waiting ", { type: "table", row: 2, col: 0 }]);
  await assert.rejects(T.call("add_comment", { id, on: { quote: "Mechanic" }, text: "Who?" }), /is in 3 of the doc's table cells/);
});
