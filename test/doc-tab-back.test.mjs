// A deleted doc tab is kept aside and comes back (lib/docs.mjs removeTab, restoreTab; POST doc/tabs?restore=): in the
// place it stood, its words as they were when it went, its comments and suggestions on it again; the doc says which
// went lately and who deleted them; the last five can come back. Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S?.stop(); });
const j = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); const t = await r.json(); if (!r.ok) { const e = new Error(t.error); e.status = r.status; throw e; } return t; };

test("deleted by an agent, a tab comes back in its place with its words, comment and suggestion", async () => {
  const { id } = await j("POST", "/api/artifacts", { type: "doc", title: "Plan" });
  const doc = `/api/artifacts/${id}/doc`;
  const prices = (await j("POST", `${doc}/tabs`, { title: "Prices" })).tab;
  await j("PUT", `${doc}/tabs/${prices}`, { markdown: "Rye is 3.50 a loaf.\n" });
  await j("POST", `${doc}/tabs`, { title: "Notes" });
  await j("POST", `/api/artifacts/${id}/comments`, { text: "Too cheap?", anchor: { tab: prices, quote: "3.50" }, page: prices });
  await j("POST", `${doc}/tabs/${prices}/edits?as=agent&name=Claude`, { edits: [{ find: "3.50", replace: "3.80" }], suggest: true });
  await j("DELETE", `${doc}/tabs/${prices}?as=agent&name=Claude`);
  const info = await j("GET", doc);
  assert.deepEqual(info.tabs.map((t) => t.title), ["Tab 1", "Notes"]);
  assert.deepEqual(info.gone.map((g) => [g.title, g.by.name, g.by.kind]), [["Prices", "Claude", "agent"]]);
  assert.equal((await j("GET", `${doc}/suggestions`)).items.length, 0, "its suggestion isn't shown while it's gone");
  const r = await j("POST", `${doc}/tabs?restore=${prices}`, {});
  assert.equal(r.restored, prices);
  const back = await j("GET", doc);
  assert.deepEqual(back.tabs.map((t) => t.title), ["Tab 1", "Prices", "Notes"], "in its place");
  assert.deepEqual(back.gone, []);
  assert.equal((await j("GET", `${doc}/tabs/${prices}`)).markdown, "Rye is 3.50 a loaf.\n");
  assert.equal((await j("GET", `${doc}/suggestions`)).items.length, 1, "its suggestion is open again");
  const threads = (await j("GET", `/api/artifacts/${id}/comments`)).threads;
  assert.deepEqual(threads.map((t) => [t.anchor.tab, t.anchor.quote, t.resolved]), [[prices, "3.50", false]]);
  // Twice: it's there already.
  await assert.rejects(j("POST", `${doc}/tabs?restore=${prices}`, {}), (e) => e.status === 409);
  // The version history has a step for each.
  const versions = await j("GET", `/api/artifacts/${id}/versions?read=0`).catch(() => j("GET", `${doc}/versions?read=0`));
  assert.ok(versions.length >= 2);
});

test("the last five deleted tabs can come back; an older one is said to be in Version history", async () => {
  const { id } = await j("POST", "/api/artifacts", { type: "doc", title: "Many" });
  const doc = `/api/artifacts/${id}/doc`;
  const tabs = [];
  for (let k = 1; k <= 7; k++) { const t = (await j("POST", `${doc}/tabs`, { title: `Part ${k}` })).tab; await j("PUT", `${doc}/tabs/${t}`, { markdown: `Words of part ${k}.\n` }); tabs.push(t); }
  for (const t of tabs) await j("DELETE", `${doc}/tabs/${t}`);
  assert.deepEqual((await j("GET", doc)).gone.map((g) => g.title), ["Part 3", "Part 4", "Part 5", "Part 6", "Part 7"]);
  await assert.rejects(j("POST", `${doc}/tabs?restore=${tabs[0]}`, {}), (e) => e.status === 404 && /Version history/.test(e.message));
  await j("POST", `${doc}/tabs?restore=${tabs[4]}`, {});
  assert.equal((await j("GET", `${doc}/tabs/${tabs[4]}`)).markdown, "Words of part 5.\n");
  assert.deepEqual((await j("GET", doc)).tabs.map((t) => t.title), ["Tab 1", "Part 5"]);
});
