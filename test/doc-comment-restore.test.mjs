// A comment an agent's rewrite moved onto its new words goes back to the words it was on when they come back: a
// version restored, or the agent's change undone (LOG Docs 9f: after Restore the comment had no highlight).

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools } from "../mcp/tools.mjs";

let S, T;
before(async () => {
  S = await startServer({ watch: false });
  const client = { async call(method, p, body) { const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); const v = await r.json(); if (!r.ok) throw new Error(v.error); return v; } };
  T = makeTools({ client, link: (p) => p, agent: () => "Claude" });
});
after(() => S.stop());
const j = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); const v = await r.json(); if (!r.ok) throw new Error(v.error); return v; };
const quote = async (id) => (await j("GET", `/api/artifacts/${id}/comments`)).threads[0].anchor.quote;

async function made(title) {
  const { id } = await j("POST", "/api/artifacts", { type: "doc", title });
  await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: "# Uptime\n\nThe service is up 99.5% of each month.\n" });
  await j("POST", `/api/artifacts/${id}/comments`, { text: "Should this be 99.9%?", anchor: { tab: "t1", quote: "99.5%", before: "The service is up ", after: " of each month.", hint: 1, blockText: "The service is up 99.5% of each month." }, page: "t1" });
  await T.call("get_doc", { id });
  await T.call("edit_doc", { id, edits: [{ find: "99.5%", replace: "most" }] });
  assert.equal(await quote(id), "most", "it follows the agent's rewrite");
  return id;
}

test("a version restored brings the comment back onto its words", async () => {
  const id = await made("Restore");
  const old = (await j("GET", `/api/artifacts/${id}/versions`)).find((v) => !v.current);
  await j("POST", `/api/artifacts/${id}/versions/${old.id}/restore`, {});
  assert.equal(await quote(id), "99.5%");
});

test("the agent's change undone brings the comment back onto its words", async () => {
  const id = await made("Undo");
  await T.call("undo_change", { id });
  assert.match((await j("GET", `/api/artifacts/${id}/doc/tabs/t1`)).markdown, /99\.5%/);
  assert.equal(await quote(id), "99.5%");
});
