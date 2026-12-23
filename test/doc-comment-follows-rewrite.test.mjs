// An agent works a comment in by rewriting the words it is on (edit_doc find and replace, replace_section): the comment
// goes onto the words the agent put in their place, so its card stays beside the change that answered it
// (lib/comments.mjs onDocTab, viewer/doc-compare.js followSpan). A person's own write is left to the page, and words
// taken out with nothing in their place leave the comment where it was, said as gone.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { parseDoc } from "../viewer/doc-md.js";
import { anchorSpan, locateSpan } from "../viewer/doc-edits.js";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());

async function j(method, p, body) {
  const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let v; try { v = JSON.parse(t); } catch { v = t; }
  return { status: r.status, v };
}
async function docWithComment(md, bi, quote) {
  const a = (await j("POST", "/api/artifacts", { type: "doc", title: "Launch" })).v, base = `/api/artifacts/${a.id}/doc`;
  assert.equal((await j("PUT", `${base}/tabs/t1`, { markdown: md })).status, 200);
  const blocks = parseDoc(md), p = blocks[bi].inl.map((r) => r.text || "").join(""), start = p.indexOf(quote);
  assert.ok(start >= 0, `"${quote}" in block ${bi}`);
  const anchor = { tab: "t1", ...anchorSpan(blocks, bi, start, bi, start + quote.length) };
  const c = await j("POST", `/api/artifacts/${a.id}/comments`, { text: "Is this still right?", anchor, page: "t1" });
  assert.equal(c.status, 201, JSON.stringify(c.v));
  return { a, base };
}
const where = async (a, base) => {
  const md = (await j("GET", `${base}/tabs/t1`)).v.markdown;
  const t = (await j("GET", `/api/artifacts/${a.id}/comments`)).v.threads[0];
  return { md, t, at: locateSpan(parseDoc(md), t.anchor) };
};
const agent = { as: "agent", name: "Claude" };

const PLAN = "# Launch\n\nWe aim for 2,000 sign-ups in the first week, then a steady climb.\n\n## Timeline\n\n- Beta opens on 3 March\n- Press day on 10 March\n- Launch on 17 March\n\n## Budget\n\nAbout 4,000 for ads.\n";

test("an agent replaces exactly the commented words: the comment is on the new words", async () => {
  const { a, base } = await docWithComment(PLAN, 1, "2,000 sign-ups in the first week");
  const e = await j("POST", `${base}/tabs/t1/edits`, { edits: [{ find: "2,000 sign-ups in the first week", replace: "1,500 sign-ups in the first two weeks" }], ...agent });
  assert.equal(e.status, 200, JSON.stringify(e.v));
  const { t, at } = await where(a, base);
  assert.equal(t.anchor.quote, "1,500 sign-ups in the first two weeks");
  assert.equal(at.bi, 1);
});

test("an agent changes part of the commented words: the comment keeps the rest and takes the new part", async () => {
  const { a, base } = await docWithComment(PLAN, 1, "2,000 sign-ups in the first week");
  assert.equal((await j("POST", `${base}/tabs/t1/edits`, { edits: [{ find: "2,000 sign-ups", replace: "1,500 sign-ups" }], ...agent })).status, 200);
  const { t, at } = await where(a, base);
  assert.equal(t.anchor.quote, "1,500 sign-ups in the first week");
  assert.ok(at);
});

test("an agent rewrites the section a comment is in: the comment goes to the line that became of its line", async () => {
  const { a, base } = await docWithComment(PLAN, 4, "Press day on 10 March");
  const md = "- Beta opens on 3 March\n- Press day moves to 12 March, after the beta feedback\n- Launch on 19 March\n";
  assert.equal((await j("POST", `${base}/tabs/t1/edits`, { edits: [{ replace_section: "Timeline", markdown: md }], ...agent })).status, 200);
  const { t, at } = await where(a, base);
  assert.equal(t.anchor.quote, "Press day moves to 12 March, after the beta feedback");
  assert.equal(at.bi, 4);
});

test("a section rewritten with none of the same words: the comment goes to the line in the same place", async () => {
  const { a, base } = await docWithComment(PLAN, 5, "Launch on 17 March");
  const md = "- Soft start in spring\n- Everyone in by April\n";
  assert.equal((await j("POST", `${base}/tabs/t1/edits`, { edits: [{ replace_section: "Timeline", markdown: md }], ...agent })).status, 200);
  const { t } = await where(a, base);
  assert.equal(t.anchor.quote, "Everyone in by April");
});

test("an agent takes the commented words out with nothing in their place: the comment stays as it was, gone", async () => {
  const { a, base } = await docWithComment(PLAN, 1, "then a steady climb");
  assert.equal((await j("POST", `${base}/tabs/t1/edits`, { edits: [{ find: ", then a steady climb", replace: "" }], ...agent })).status, 200);
  const { t, at } = await where(a, base);
  assert.equal(t.anchor.quote, "then a steady climb");
  assert.equal(at, null);
});

test("a person's own write is left to the page: the comment isn't moved by the server", async () => {
  const { a, base } = await docWithComment(PLAN, 1, "2,000 sign-ups in the first week");
  const next = PLAN.replace("2,000 sign-ups in the first week", "1,500 sign-ups in the first two weeks");
  assert.equal((await j("PUT", `${base}/tabs/t1`, { markdown: next })).status, 200);
  const { t } = await where(a, base);
  assert.equal(t.anchor.quote, "2,000 sign-ups in the first week");
});

test("an agent's change elsewhere in the line leaves the comment on its own words", async () => {
  const { a, base } = await docWithComment(PLAN, 1, "2,000 sign-ups");
  assert.equal((await j("POST", `${base}/tabs/t1/edits`, { edits: [{ find: "a steady climb", replace: "slow growth" }], ...agent })).status, 200);
  const { t, at } = await where(a, base);
  assert.equal(t.anchor.quote, "2,000 sign-ups");
  assert.ok(at);
});
