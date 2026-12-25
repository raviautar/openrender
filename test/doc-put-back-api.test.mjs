// Put this back for an agent: one part of an older version of a doc, named by words in it, back where it stood, the rest
// as it is now, in one call (restore_version with part), as the page's Put this back does. Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

let S, T;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  const client = {
    async call(method, p, body) {
      const res = await fetch(S.url + p, { method, headers: { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) }), j = await res.json().catch(() => null);
      if (!res.ok) throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j });
      return j;
    },
  };
  T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
});
after(async () => { await S.stop(); });
// (the version with the table in it: the first one with words)
const withTable = async (id) => { for (const v of (await j("GET", `/api/artifacts/${id}/doc/versions`)).body.reverse()) if (/Spelt/.test((await j("GET", `/api/artifacts/${id}/doc/versions/${v.id}`)).body.md?.t1 || "")) return v.id; };
const j = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };

const V1 = "## Prices\n\nRye is 3.50 a loaf.\n\n| Loaf | Price |\n| --- | --- |\n| Rye | 3.50 |\n| Spelt | 4.20 |\n\nWe bake on:\n\n- Monday\n- Thursday\n\nThe end.\n";

test("a table deleted saves ago comes back where it stood, by one call, the lines written since kept", async () => {
  const { body: a } = await j("POST", "/api/artifacts", { type: "doc", title: "Bakery prices" }), tab = `/api/artifacts/${a.id}/doc/tabs/t1`;
  await j("PUT", tab, { markdown: V1 });
  const first = await withTable(a.id);
  // an agent takes the table out (a version of its own), then several saves of other words since
  await j("POST", `${tab}/edits?as=agent&name=Claude`, { edits: [{ find: "| Loaf | Price |\n| --- | --- |\n| Rye | 3.50 |\n| Spelt | 4.20 |\n\n", replace: "" }] });
  let md = V1.replace("| Loaf | Price |\n| --- | --- |\n| Rye | 3.50 |\n| Spelt | 4.20 |\n\n", "");
  for (const line of ["Ask the mill.", "Order flour.", "Clean the oven."]) { md += `\n${line}\n`; await j("PUT", tab, { markdown: md, base: (await j("GET", tab)).body.hash }); }
  md = md.replace("- Thursday\n", "- Thursday\n- Saturday\n");
  await j("PUT", tab, { markdown: md, base: (await j("GET", tab)).body.hash });

  const r = JSON.parse(await T.call("restore_version", { id: a.id, version: first, part: "table" }));
  assert.match(r.put, /The table is back where it stood/);
  const now = (await j("GET", tab)).body.markdown;
  assert.equal(now, md.replace("Rye is 3.50 a loaf.\n\n", "Rye is 3.50 a loaf.\n\n| Loaf | Price |\n| --- | --- |\n| Rye | 3.50 |\n| Spelt | 4.20 |\n\n"));
  // a second time: it is there already
  await assert.rejects(T.call("restore_version", { id: a.id, version: first, part: "table" }), /table “Loaf \| Price .*” is in today's doc already/);
  await assert.rejects(T.call("restore_version", { id: a.id, version: first, part: "We bake on" }), /paragraph “We bake on:” is in today's doc already/);
});

test("a part by its words: a paragraph over the line it became, a list whole; words in two parts, or none, say which parts there are", async () => {
  const { body: a } = await j("POST", "/api/artifacts", { type: "doc", title: "Bakery prices" }), tab = `/api/artifacts/${a.id}/doc/tabs/t1`;
  await j("PUT", tab, { markdown: V1 });
  const first = await withTable(a.id);
  await j("POST", `${tab}/edits?as=agent&name=Claude`, { edits: [{ find: "| Loaf | Price |\n| --- | --- |\n| Rye | 3.50 |\n| Spelt | 4.20 |\n\n", replace: "" }, { find: "- Monday\n- Thursday\n\n", replace: "" }, { find: "Rye is 3.50 a loaf.", replace: "Rye is 3.80 a loaf from May." }] });

  await assert.rejects(T.call("restore_version", { id: a.id, version: first, part: "rye" }), /2 parts have those words: paragraph “Rye is 3\.50 a loaf\.”, table/);
  await assert.rejects(T.call("restore_version", { id: a.id, version: first, part: "croissant" }), /no part of that version not in today's doc has those words/);
  assert.match(await T.call("restore_version", { id: a.id, version: first, part: "Rye is 3.50" }), /The paragraph is back in place of “Rye is [^”]+”, which it became since/, "with the words that went");
  assert.equal((await j("GET", tab)).body.markdown, "## Prices\n\nRye is 3.50 a loaf.\n\nWe bake on:\n\nThe end.\n");
  const r = JSON.parse(await T.call("restore_version", { id: a.id, version: first, part: "Thursday" }));
  assert.match(r.put, /The list is back/);
  assert.equal((await j("GET", tab)).body.markdown, "## Prices\n\nRye is 3.50 a loaf.\n\nWe bake on:\n\n- Monday\n- Thursday\n\nThe end.\n");
});
