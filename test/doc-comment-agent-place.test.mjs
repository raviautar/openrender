// An agent writes a doc while no page has it open, adding or taking out lines above a comment's line: the comment's
// saved place follows its line on the server (lib/comments.mjs onDocTab), so the next page to open finds it on its own
// line and not on the same words elsewhere.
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
async function docWithComment(md, bi, start, end) {
  const a = (await j("POST", "/api/artifacts", { type: "doc", title: "Plan" })).v, base = `/api/artifacts/${a.id}/doc`;
  assert.equal((await j("PUT", `${base}/tabs/t1`, { markdown: md })).status, 200);
  const anchor = { tab: "t1", ...anchorSpan(parseDoc(md), bi, start, bi, end) };
  const c = await j("POST", `/api/artifacts/${a.id}/comments`, { text: "Which ones?", anchor, page: "t1" });
  assert.equal(c.status, 201, JSON.stringify(c.v));
  return { a, base };
}
const where = async (a, base) => {
  const md = (await j("GET", `${base}/tabs/t1`)).v.markdown;
  const t = (await j("GET", `/api/artifacts/${a.id}/comments`)).v.threads[0];
  return { md, at: locateSpan(parseDoc(md), t.anchor) };
};

test("an agent puts the same words in as a new line above a commented line: the comment stays on its own line", async () => {
  const md = "# Plan\n\n- Tomatoes in the south bed\n- Beans along the fence\n- Herbs by the shed\n";
  const { a, base } = await docWithComment(md, 2, 0, 21);
  const e = await j("POST", `${base}/tabs/t1/edits`, { edits: [{ after_heading: "Plan", insert: "Beans along the fence" }], as: "agent", name: "Claude" });
  assert.equal(e.status, 200, JSON.stringify(e.v));
  const { md: now, at } = await where(a, base);
  const blocks = parseDoc(now);
  assert.equal(blocks.filter((b) => b.inl?.map((r) => r.text || "").join("") === "Beans along the fence").length, 2, now);
  assert.equal(at.bi, blocks.findIndex((b) => b.type === "bullet" && /Beans/.test(b.inl.map((r) => r.text || "").join(""))), "on the list item, not the new line");
});

test("an agent takes lines out above a commented line, the same words higher up: the comment stays on its own line", async () => {
  const md = "Intro\n\nBeans along the fence\n\nOne\n\nTwo\n\nThree\n\nFour\n\nBeans along the fence\n";
  const { a, base } = await docWithComment(md, 6, 0, 21);
  const next = "Intro\n\nBeans along the fence\n\nBeans along the fence\n";
  assert.equal((await j("PUT", `${base}/tabs/t1`, { markdown: next, as: "agent", name: "Claude" })).status, 200);
  const { at } = await where(a, base);
  assert.equal(at.bi, 2);
});
