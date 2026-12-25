// A suggestion on a table is one cell's words, one row or one column put in or taken out, never the whole table
// (viewer/doc-table-edits.js): an agent's three suggestions on three rows of one table stand side by side, each kept or
// left on its own, in any order; a Word file that comes back with changes in a table brings them the same way, by who
// made each; a cell's suggestion goes out to Word as a tracked change in that cell. Made-up numbers.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { readZip, zip } from "../lib/zip.mjs";
import { makeTools } from "../mcp/tools.mjs";
import { suggestionsForEdits, acceptInto, placeOf, describeSuggestion, sgParts, ofTable } from "../viewer/doc-edits.js";
import { parseDoc, serializeDoc } from "../viewer/doc-md.js";

const TABLE = "| Quarter | Sales | Cost |\n| --- | --- | --- |\n| Q1 | 21 | 10 |\n| Q2 | 30 | 12 |\n| Q3 | 28 | 11 |";
const MD = `## Numbers\n\nThe year so far.\n\n${TABLE}\n\nMore below.\n`;
const swap = (from, to) => [{ find: from, replace: to }];
const tableOf = (md) => serializeDoc(parseDoc(md).filter((b) => b.type === "table")).trim();

test("three edits on three rows are three suggestions, each kept in any order, the others still in place", () => {
  const one = suggestionsForEdits(MD, swap("| Q1 | 21 | 10 |", "| Q1 | 24 | 10 |"));
  const two = suggestionsForEdits(MD, swap("| Q2 | 30 | 12 |", "| Q2 | 30 | 15 |"));
  const three = suggestionsForEdits(MD, swap("| Q3 | 28 | 11 |", "| Q3 | 28 | 11 |\n| Q4 | 33 | 14 |"));
  for (const s of [one, two, three]) { assert.equal(s.length, 1); assert.ok(ofTable(s[0]), "not the whole table"); }
  assert.equal(describeSuggestion(one[0]), "in the table, row “Q1”, column “Sales”: replace “21” with “24”");
  assert.deepEqual(sgParts(three[0]), [["Add a row", "Q4 · 33 · 14"]]);
  const want = "| Quarter | Sales | Cost |\n| --- | --- | --- |\n| Q1 | 24 | 10 |\n| Q2 | 30 | 15 |\n| Q3 | 28 | 11 |\n| Q4 | 33 | 14 |";
  for (const order of [[0, 1, 2], [2, 1, 0], [1, 2, 0]]) {
    const blocks = parseDoc(MD), all = [one[0], two[0], three[0]];
    for (const k of order) { assert.ok(placeOf(blocks, all[k]), "each still has its place after the others"); acceptInto(blocks, all[k]); }
    assert.equal(tableOf(serializeDoc(blocks)), want, `order ${order}`);
  }
  // Only the second kept: the others leave the table as it was.
  const blocks = parseDoc(MD);
  acceptInto(blocks, two[0]);
  assert.equal(tableOf(serializeDoc(blocks)), TABLE.replace("| 12 |", "| 15 |"));
});

test("a row and a column taken out, a column put in, and his own change to a cell meanwhile stays", () => {
  const gone = suggestionsForEdits(MD, swap("| Q2 | 30 | 12 |\n", ""));
  assert.deepEqual(gone.map((s) => [s.kind, !!s.del]), [["row", true]]);
  const noCost = suggestionsForEdits(MD, swap(TABLE, TABLE.replace(/ Cost \|| --- \|$| 10 \|| 12 \|| 11 \|/gm, "")));
  assert.deepEqual(noCost.map((s) => [s.kind, !!s.del, s.quote]), [["col", true, "Cost"]]);
  const margin = suggestionsForEdits(MD, swap(TABLE, TABLE.replace("Cost |", "Cost | Margin |").replace("--- | --- | --- |", "--- | --- | --- | --- |").replace("| Q1 | 21 | 10 |", "| Q1 | 21 | 10 | 11 |").replace("| Q2 | 30 | 12 |", "| Q2 | 30 | 12 | 18 |").replace("| Q3 | 28 | 11 |", "| Q3 | 28 | 11 | 17 |")));
  assert.deepEqual(margin.map((s) => s.kind), ["col"]);
  assert.match(describeSuggestion(margin[0]), /add a column to the table after “Cost”: “Margin”/);
  // He changes Q1's sales by hand, then a row goes above Q3; then he takes the column and drops the row.
  const blocks = parseDoc(MD.replace("| Q1 | 21 |", "| Q1 | 22 |").replace("| Q3 |", "| Q2b | 1 | 1 |\n| Q3 |"));
  acceptInto(blocks, margin[0]);
  acceptInto(blocks, gone[0]);
  assert.equal(tableOf(serializeDoc(blocks)), "| Quarter | Sales | Cost | Margin |\n| --- | --- | --- | --- |\n| Q1 | 22 | 10 | 11 |\n| Q2b | 1 | 1 | |\n| Q3 | 28 | 11 | 17 |");
  // A header changed too: that can't be told apart cell by cell from its look, so it is still the whole table.
  const look = suggestionsForEdits(MD, swap(TABLE, TABLE.replace("| --- | --- | --- |", "| --- | ---: | --- |")));
  assert.ok(!look.some(ofTable));
});

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S?.stop(); });
const j = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); const t = await r.json(); if (!r.ok) throw new Error(t.error); return t; };

test("an agent's three suggestions on one table: three cards, he keeps two and leaves one, and Word has a cell's", async () => {
  const { id } = await j("POST", "/api/artifacts", { type: "doc", title: "Year" });
  await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: MD });
  const client = {
    async call(method, p, body) {
      const res = await fetch(S.url + p, { method, headers: { "x-openrender-agent": "Claude", "x-openrender-session": "sess-table", ...(body == null ? {} : { "content-type": "application/json" }) }, body: body == null ? undefined : JSON.stringify(body) });
      const t = await res.json(); if (!res.ok) throw new Error(t.error); return t;
    },
  };
  const T = makeTools({ client, link: (p) => p, agent: () => "Claude" });
  for (const [a, b] of [["| Q1 | 21 | 10 |", "| Q1 | 24 | 10 |"], ["| Q2 | 30 | 12 |", "| Q2 | 30 | 15 |"], ["| Q3 | 28 | 11 |", "| Q3 | 28 | 11 |\n| Q4 | 33 | 14 |"]]) {
    const r = JSON.parse(await T.call("suggest_doc", { id, edits: swap(a, b) }));
    assert.equal(r.suggestions.length, 1);
    assert.ok(r.suggestions[0].what, "said in words");
  }
  const items = (await j("GET", `/api/artifacts/${id}/doc/suggestions`)).items;
  assert.equal(items.length, 3, "side by side, none withdrawn");
  // Word: the open cell suggestion is a tracked change in its cell; the row is said to be left out.
  const r = await fetch(`${S.url}/api/artifacts/${id}/doc/export?format=docx`);
  const x = readZip(Buffer.from(await r.arrayBuffer())).find((f) => f.name === "word/document.xml").data.toString("utf8");
  assert.match(x, /<w:tc>(?:(?!<\/w:tc>).)*<w:delText[^>]*>21<\/w:delText>(?:(?!<\/w:tc>).)*<w:t[^>]*>24<\/w:t>/, "21 struck and 24 put in, in that cell");
  assert.match(decodeURIComponent(r.headers.get("x-openrender-left-out") || ""), /table's row or column/);
  await j("POST", `/api/artifacts/${id}/doc/suggestions/${items[2].id}/accept`, {});
  await j("POST", `/api/artifacts/${id}/doc/suggestions/${items[1].id}/reject`, {});
  await j("POST", `/api/artifacts/${id}/doc/suggestions/${items[0].id}/accept`, {});
  assert.equal(tableOf((await j("GET", `/api/artifacts/${id}/doc/tabs/t1`)).markdown), "| Quarter | Sales | Cost |\n| --- | --- | --- |\n| Q1 | 24 | 10 |\n| Q2 | 30 | 12 |\n| Q3 | 28 | 11 |\n| Q4 | 33 | 14 |");
});

// Word's pass: a cell's number changed by Mila, another by Tom, each a tracked change in its cell.
function inWord(buf) {
  const files = readZip(buf), doc = files.find((f) => f.name === "word/document.xml");
  let x = doc.data.toString("utf8");
  const change = (from, to, who, n) => {
    const re = new RegExp(`<w:r>(<w:rPr>(?:(?!</w:rPr>).)*</w:rPr>)?<w:t xml:space="preserve">${from}</w:t></w:r>`);
    assert.match(x, re, `the cell ${from} is one run`);
    const A = `w:author="${who}" w:date="2026-12-20T10:00:00Z"`;
    x = x.replace(re, (m, rpr = "") => `<w:del w:id="${n}" ${A}><w:r>${rpr}<w:delText>${from}</w:delText></w:r></w:del><w:ins w:id="${n + 1}" ${A}><w:r>${rpr}<w:t>${to}</w:t></w:r></w:ins>`);
  };
  change("21", "24", "Mila Okafor", 901);
  change("12", "15", "Tom Reyes", 903);
  doc.data = Buffer.from(x);
  return zip(files);
}

test("a Word file back with changes in a table: each cell a suggestion by who made it", async () => {
  const { id } = await j("POST", "/api/artifacts", { type: "doc", title: "Year in Word" });
  await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: MD });
  const out = Buffer.from(await (await fetch(`${S.url}/api/artifacts/${id}/doc/export?format=docx`)).arrayBuffer());
  const r = await (await fetch(`${S.url}/api/artifacts/${id}/doc/word?back=1`, { method: "POST", body: inWord(out) })).json();
  assert.equal(r.suggestions, 2, JSON.stringify(r));
  assert.ok(!(r.notes || []).some((n) => /table/.test(n)), "no table left to change by hand");
  const items = (await j("GET", `/api/artifacts/${id}/doc/suggestions`)).items;
  assert.deepEqual(items.map((s) => [s.author.name, s.quote, s.text]).sort(), [["Mila Okafor", "21", "24"], ["Tom Reyes", "12", "15"]]);
  // Tom's kept, Mila's left.
  await j("POST", `/api/artifacts/${id}/doc/suggestions/${items.find((s) => s.author.name === "Tom Reyes").id}/accept`, {});
  assert.equal(tableOf((await j("GET", `/api/artifacts/${id}/doc/tabs/t1`)).markdown), TABLE.replace("| 12 |", "| 15 |"));
});
