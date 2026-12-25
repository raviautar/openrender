// An agent's change he takes back: its answer in the comment on those words doesn't go on saying it's done
// (lib/comments.mjs undoneOn, from the undo in lib/http.mjs). The page says "You undid this change" under it; an
// agent reading the comments is told the same. Its answers elsewhere stay as they are. Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S?.stop(); });
const j = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); const t = await r.json(); if (!r.ok) throw new Error(t.error); return t; };

test("he undoes the agent's change to one paragraph: its 'done' in that comment says it was undone, the other stays", async () => {
  const { id } = await j("POST", "/api/artifacts", { type: "doc", title: "Shop plan" });
  const doc = `/api/artifacts/${id}/doc`;
  await j("PUT", `${doc}/tabs/t1`, { markdown: "## Plan\n\nWe open a second shop in the old bakery on the corner of the market square next spring.\n\nThe shop sells drills.\n" });
  const long = await j("POST", `/api/artifacts/${id}/comments`, { text: "too long", anchor: { tab: "t1", quote: "We open a second shop" }, page: "t1" });
  const shop = await j("POST", `/api/artifacts/${id}/comments`, { text: "which shop", anchor: { tab: "t1", quote: "The shop sells drills." }, page: "t1" });
  // The agent shortens the first, names the shop in the second, and answers both.
  await j("POST", `${doc}/tabs/t1/edits?as=agent&name=Claude`, { edits: [
    { find: "We open a second shop in the old bakery on the corner of the market square next spring.", replace: "We open a second shop next spring." },
    { find: "The shop sells drills.", replace: "The tool shop sells drills." },
  ] });
  await j("POST", `/api/artifacts/${id}/comments/${long.id}/messages`, { text: "Shortened it to one line.", as: "agent", name: "Claude" });
  await j("POST", `/api/artifacts/${id}/comments/${shop.id}/messages`, { text: "Named it: the tool shop.", as: "agent", name: "Claude" });
  const c = (await j("GET", `/api/artifacts/${id}/agent`)).changes[0];
  // He takes back only the first paragraph (See what changed, one place).
  const key = c.places.find((p) => /second shop/.test(JSON.stringify(p))).key;
  await j("POST", `/api/artifacts/${id}/agent/changes/${c.id}/undo`, { only: [key] });
  assert.match((await j("GET", `${doc}/tabs/t1`)).markdown, /market square next spring\.[\s\S]*The tool shop sells drills\./, "only that paragraph went back");
  const threads = (await j("GET", `/api/artifacts/${id}/comments`)).threads;
  const last = (tid) => threads.find((t) => t.id === tid).messages.at(-1);
  assert.equal(last(long.id).undone?.by, "You", "said under its answer");
  assert.equal(last(shop.id).undone, undefined, "its other answer stands");
  // An agent reading the comments is told.
  const seen = await j("GET", `/api/comments?id=${id}&status=all&as=agent`);
  const msg = seen.find((t) => (t.thread ?? t.id) === long.id).messages.at(-1);
  assert.equal(msg.undone, "The user undid this change");
});

test("the same figure in two lines, both changed: only the comment on the line taken back says it was undone", async () => {
  const { id } = await j("POST", "/api/artifacts", { type: "doc", title: "Rent" }), doc = `/api/artifacts/${id}/doc`;
  await j("PUT", `${doc}/tabs/t1`, { markdown: "The rent for the shop is 900 a month.\n\nThe deposit for the shop is 900 once.\n" });
  const on = (before, after) => j("POST", `/api/artifacts/${id}/comments`, { text: "per what?", anchor: { tab: "t1", quote: "900", before, after }, page: "t1" });
  const rent = await on("The rent for the shop is ", " a month."), deposit = await on("The deposit for the shop is ", " once.");
  await j("POST", `${doc}/tabs/t1/edits?as=agent&name=Claude`, { edits: [{ find: "900 a month", replace: "900 a year" }, { find: "900 once", replace: "900 twice" }] });
  for (const t of [rent, deposit]) await j("POST", `/api/artifacts/${id}/comments/${t.id}/messages`, { text: "Done.", as: "agent", name: "Claude" });
  const c = (await j("GET", `/api/artifacts/${id}/agent`)).changes[0];
  await j("POST", `/api/artifacts/${id}/agent/changes/${c.id}/undo`, { only: [c.places.find((p) => /rent/.test(p.label)).key] });
  const threads = (await j("GET", `/api/artifacts/${id}/comments`)).threads, last = (t) => threads.find((x) => x.id === t.id).messages.at(-1);
  assert.equal(last(rent).undone?.by, "You"); assert.equal(last(deposit).undone, undefined);
});
