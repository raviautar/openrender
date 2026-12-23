// A | inside a mark in a table cell splits nothing: a dropdown ([[select: To do | Done]]), a link's words, address or
// title, a mention, as code already did. Written as typed, it reads as one cell and comes back the same; changed, it
// is written with \| (what every Markdown reader takes). Made-up content.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { parseDoc, serializeDoc, readText } from "../viewer/doc-md.js";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());

const table = (md) => parseDoc(md).find((b) => b.type === "table");
const cell = (c) => c.map((r) => (r.atom === "select" ? `<select ${r.options.join("/")} ${r.options[r.selected] ?? "-"}>` : r.link ? `<${r.text} → ${r.link}${r.tip ? ` "${r.tip}"` : ""}>` : r.code ? `<code ${r.text}>` : r.atom ? `<${r.atom}>` : r.text)).join("");

test("a dropdown in a cell, with plain pipes or with \\|, is one cell", () => {
  const md = "| Task | Status |\n|---|---|\n| Close the street | [[select: *To do | Asked | Done]] |\n| Posters | [[select: To do \\| *Asked \\| Done]] |\n";
  const t = table(md);
  assert.deepEqual(t.rows.map((r) => r.length), [2, 2, 2]);
  assert.equal(cell(t.rows[1][1]), "<select To do/Asked/Done To do>");
  assert.equal(cell(t.rows[2][1]), "<select To do/Asked/Done Asked>");
  // Unchanged, it comes back as it was written; changed, with \| in the cell.
  assert.equal(serializeDoc(parseDoc(md)), md);
  const b = parseDoc(md);
  delete b[0].raw;
  assert.equal(serializeDoc(b), "| Task | Status |\n| --- | --- |\n| Close the street | [[select: *To do \\| Asked \\| Done]] |\n| Posters | [[select: To do \\| *Asked \\| Done]] |\n");
  assert.deepEqual(table(serializeDoc(b)).rows.map((r) => r.map(cell)), t.rows.map((r) => r.map(cell)));
});

test("links, mentions and code with a | stay in their cell", () => {
  const md = "| Who | Where | Code |\n|---|---|---|\n| [@Sam | Lee](#person=Sam%20Lee) | [the site](https://example.test \"plans | dates\") | `a|b` |\n";
  const t = table(md);
  assert.deepEqual(t.rows.map((r) => r.length), [3, 3]);
  assert.equal(readText(t.rows[1][0]).includes("Sam | Lee"), true);
  assert.equal(cell(t.rows[1][1]), '<the site → https://example.test "plans | dates">');
  assert.equal(cell(t.rows[1][2]), "<code a|b>");
  // as written, but for the | in code, which GitHub would split at: escaped there
  assert.equal(serializeDoc(parseDoc(md)), md.replace("`a|b`", "`a\\|b`"));
  assert.deepEqual(parseDoc(serializeDoc(parseDoc(md)))[0].rows, t.rows);
});

test("a [ that is only words still splits at its pipes", () => {
  // Three columns: the [ opens nothing, so its row splits as it always did.
  const t = table("| a | b | c |\n|---|---|---|\n| [ one | two ] | three |\n");
  assert.deepEqual(t.rows[1].map(readText), ["[ one", "two ]", "three"]);
  // A row with more cells than the head keeps its marks whole only when that gives the head's count.
  const u = table("| a | b |\n|---|---|\n| [x](y) | z |\n");
  assert.deepEqual(u.rows[1].map((c) => cell(c)), ["<x → y>", "z"]);
});

test("a row full of brackets that never close reads fast", () => {
  const row = "| " + "[[ [ | ".repeat(4000) + "|";
  const md = `| a | b |\n|---|---|\n${row}\n`;
  const t0 = performance.now();
  parseDoc(md);
  assert.ok(performance.now() - t0 < 1000, `took ${Math.round(performance.now() - t0)} ms`);
});

test("an agent's write_doc and get_doc: the dropdown stays in its cell", async () => {
  const call = async (method, p, body) => (await fetch(S.url + p, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) })).json();
  const a = await call("POST", "/api/artifacts", { type: "doc", title: "Street party" });
  const md = "| Task | Status |\n|---|---|\n| Borrow tables | [[select: *To do | Asked | Done]] |\n";
  await call("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: md });
  const got = await call("GET", `/api/artifacts/${a.id}/doc/tabs/t1`);
  assert.equal(got.markdown, md);
  assert.deepEqual(table(got.markdown).rows.map((r) => r.length), [2, 2]);
  const html = await (await fetch(`${S.url}/api/artifacts/${a.id}/doc/export?format=html`)).text();
  assert.doesNotMatch(html, /\[\[select: \*To do<\/td>/);
  assert.match(html, /<td>Borrow tables<\/td><td><span class="select">To do<\/span><\/td><\/tr>/);
});
