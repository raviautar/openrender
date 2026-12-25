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
    const blocks = parseDoc(MD), all = structuredClone([one[0], two[0], three[0]]);
    for (const [i, k] of order.entries()) { assert.ok(placeOf(blocks, all[k]), "each still has its place after the others"); acceptInto(blocks, all[k], order.slice(i + 1).map((x) => all[x])); }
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

// What the person has once every suggestion is accepted, in the order given (as the server does it: the ones still open
// go along with what each changes).
const taken = (md, list) => { const blocks = parseDoc(md), left = structuredClone(list); while (left.length) acceptInto(blocks, left.shift(), left); return serializeDoc(blocks.map((b) => ({ ...b, raw: null }))); };
const said = (md) => taken(md, []);

test("a table's changes that only make the new table together are one suggestion, and nothing of it is lost", () => {
  const cases = {
    "a row and a column at once: the new row's figure in the new column": TABLE.replace("Cost |", "Cost | Margin |").replace("| --- |", "| --- | --- |").replace("| 10 |", "| 10 | 11 |").replace("| 12 |", "| 12 | 18 |").replace("| 11 |", "| 11 | 17 |") + "\n| Q4 | 33 | 14 | 19 |",
    "a column put in with a row, and another renamed": `${TABLE.replace("Cost |", "Cost | Margin |").replace("| --- |", "| --- | --- |").replace("| 10 |", "| 10 | 11 |").replace("| Q2 | 30 | 12 |", "| Spring | 30 | 12 | 18 |").replace(/\| 11 \|$/, "| 11 | 17 |")}\n| Q4 | 33 | 14 | 19 |`,
    "a word that becomes a link": TABLE.replace("| 12 |", "| [the bill](https://example.com/bill) |"),
  };
  for (const [name, want] of Object.entries(cases)) {
    const list = suggestionsForEdits(MD, swap(TABLE, want));
    assert.deepEqual(list.map((s) => s.kind), ["group"], name);
    assert.equal(taken(MD, list), said(MD.replace(TABLE, want)), name);
  }
  // A column put in and a row renamed stand each on their own, in either order.
  const spring = TABLE.replace("Cost |", "Cost | Margin |").replace("| --- |", "| --- | --- |").replace("| 10 |", "| 10 | 11 |").replace("| Q2 | 30 | 12 |", "| Spring | 30 | 12 | 18 |").replace(/\| 11 \|$/, "| 11 | 17 |"), each = suggestionsForEdits(MD, swap(TABLE, spring));
  assert.deepEqual(each.map((s) => s.kind), ["text", "col"]);
  for (const list of [each, [each[1], each[0]]]) assert.equal(taken(MD, list), said(MD.replace(TABLE, spring)));
  // A row that is another row now: that one out and this one in, one card.
  const other = TABLE.replace("| Q2 | 30 | 12 |", "| Summer | 41 | 9 |"), one = suggestionsForEdits(MD, swap(TABLE, other));
  assert.deepEqual(one.map((s) => [s.kind, s.parts?.map((p) => [p.kind, !!p.del])]), [["group", [["row", true], ["row", false]]]]);
  assert.equal(describeSuggestion(one[0]), "delete the table's row “Q2 · 30 · 12”; add a row to the table after “Q2 · 30 · 12”: “Summer · 41 · 9”");
  assert.equal(taken(MD, one), said(MD.replace(TABLE, other)));
  // A figure in every row of a long table is one card to say yes to, not a hundred; thirty stand each on its own.
  const long = (n, k) => "| Item | Budget |\n| --- | --- |\n" + Array.from({ length: n }, (_, r) => `| Item ${r} | ${(r + 1) * k} |`).join("\n");
  assert.deepEqual(suggestionsForEdits(`${long(100, 1)}\n`, swap(long(100, 1), long(100, 3))).map((s) => s.kind), ["group"]);
  assert.equal(suggestionsForEdits(`${long(30, 1)}\n`, swap(long(30, 1), long(30, 3))).length, 30);
});

test("a suggestion for a whole table never puts back a figure he changed since, however long the table", () => {
  const rows = (n, last, left) => `| Item | Budget |${left ? " Left |" : ""}\n| --- | --- |${left ? " --- |" : ""}\n` + Array.from({ length: n }, (_, r) => `| ${left && !r ? "Barn" : `Item ${r}`} | ${r === n - 1 ? last : 100 + r} |${left ? ` ${r} |` : ""}`).join("\n") + (left ? "\n| Shed | 5 | 6 |" : "");
  for (const n of [4, 40]) {
    const list = suggestionsForEdits(rows(n, 900), swap(rows(n, 900), rows(n, 900, true)));
    assert.deepEqual(list.map((s) => s.kind), ["group"]);
    const blocks = parseDoc(rows(n, 777));
    assert.throws(() => acceptInto(blocks, list[0]), /no longer there/, `${n} rows`);
    assert.equal(serializeDoc(blocks).trim(), rows(n, 777), "his table as it was");
    assert.equal(taken(rows(n, 900), list), said(rows(n, 900, true)), "and it goes in where nobody did");
  }
});

test("random edits of a table: every suggestion accepted, in order, backwards or shuffled, gives the table proposed", () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, int = (n) => Math.floor(rnd() * n), pick = (a) => a[int(a.length)];
  const cell = () => (rnd() < 0.12 ? "" : Array.from({ length: 1 + int(3) }, () => pick("Bread Milk Rice Total 10 20 30 100 1,200 yes no Ana Ben".split(" "))).join(" "));
  const md = (t) => t.map((r, i) => `| ${r.join(" | ")} |${i ? "" : `\n|${" --- |".repeat(r.length)}`}`).join("\n");
  let apart = 0;
  for (let k = 0; k < (process.env.FULL ? 5000 : 300); k++) {
    const w = 2 + int(3), t = [Array.from({ length: w }, (_, c) => pick(["Item", "Price", "Who"]) + c), ...Array.from({ length: 1 + int(6) }, () => Array.from({ length: w }, cell))], n = structuredClone(t);
    for (let m = 1 + int(3); m--;) {
      const x = rnd(), at = 1 + int(n.length - 1), c = int(n[0].length);
      if (x < 0.5) n[at][c] = cell();
      else if (x < 0.65) n.splice(at, 0, n[0].map(cell));
      else if (x < 0.75 && n.length > 2) n.splice(at, 1);
      else if (x < 0.87) n.forEach((r, i) => r.splice(c, 0, i ? cell() : `New${m}`));
      else if (n[0].length > 1) n.forEach((r) => r.splice(c, 1));
    }
    if (md(t) === md(n)) continue;
    const from = `# Budget\n\n10 words here.\n\n${md(t)}\n\nEnd.\n`, want = said(from.replace(md(t), () => md(n)));
    const list = suggestionsForEdits(from, swap(md(t), md(n)));
    if (list.some(ofTable)) apart++;
    for (const order of [list, [...list].reverse(), list.map((s) => [rnd(), s]).sort((x, y) => x[0] - y[0]).map((x) => x[1])]) assert.equal(taken(from, order), want, `case ${k}:\n${md(t)}\n->\n${md(n)}`);
  }
  assert.ok(apart > 150, `most stay cell by cell: ${apart}`);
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

test("a Word file back with a row renamed by one and its figure changed by another: each their own card, the lines too", async () => {
  const { id } = await j("POST", "/api/artifacts", { type: "doc", title: "Year whole" });
  await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: MD });
  const files = readZip(Buffer.from(await (await fetch(`${S.url}/api/artifacts/${id}/doc/export?format=docx`)).arrayBuffer())), doc = files.find((f) => f.name === "word/document.xml");
  let x = doc.data.toString("utf8"), n = 900;
  for (const [from, to, who] of [["The year so far.", "Numbers up to now, by quarter.", "Ana Ruiz"], ["Q2", "April, May and June, the whole quarter", "Mila Okafor"], ["30", "1,450 pounds", "Tom Reyes"], ["More below.", "More is below.", "Ben Cole"]]) {
    const re = new RegExp(`<w:r>(<w:rPr>(?:(?!</w:rPr>).)*</w:rPr>)?<w:t xml:space="preserve">${from.replace(".", "\\.")}</w:t></w:r>`), A = `w:author="${who}" w:date="2026-12-20T10:00:00Z"`;
    assert.match(x, re);
    x = x.replace(re, (m, rpr = "") => `<w:del w:id="${n++}" ${A}><w:r>${rpr}<w:delText>${from}</w:delText></w:r></w:del><w:ins w:id="${n++}" ${A}><w:r>${rpr}<w:t>${to}</w:t></w:r></w:ins>`);
  }
  doc.data = Buffer.from(x);
  const r = await (await fetch(`${S.url}/api/artifacts/${id}/doc/word?back=1`, { method: "POST", body: zip(files) })).json();
  assert.ok(!(r.notes || []).some((v) => /by hand/.test(v)), "nothing left to do by hand");
  const items = (await j("GET", `/api/artifacts/${id}/doc/suggestions`)).items;
  assert.deepEqual(items.map((s) => [s.kind, s.author.name]), [["group", "Ana Ruiz"], ["text", "Mila Okafor"], ["text", "Tom Reyes"], ["text", "Ben Cole"]]);
  for (const s of items) await j("POST", `/api/artifacts/${id}/doc/suggestions/${s.id}/accept`, {});
  assert.equal(said((await j("GET", `/api/artifacts/${id}/doc/tabs/t1`)).markdown), said(MD.replace("The year so far.", "Numbers up to now, by quarter.").replace("| Q2 | 30 |", "| April, May and June, the whole quarter | 1,450 pounds |").replace("More below", "More is below")));
});
