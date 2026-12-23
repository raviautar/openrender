// A doc's versions compared: a version can be given a name ("handed in"), a named one keeps its words (what is
// written after it is a version of its own) and stays when the history is thinned; any two versions can be compared;
// a paragraph whose words changed is one changed paragraph with the words that came and went, not the whole paragraph
// twice. Made-up content.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { thin, alone } from "../lib/version-mark.mjs";
import { parseDoc, readText } from "../viewer/doc-md.js";
import { diffBlocks } from "../viewer/doc-edits.js";
import { wordOps, pairBlocks, counted, saidOf } from "../viewer/doc-compare.js";

let S;
const call = async (method, p, body) => {
  const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const ok = async (...a) => { const r = await call(...a); assert.ok(r.status < 300, `${a[0]} ${a[1]}: ${JSON.stringify(r.body)}`); return r.body; };
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());

const PARA = "Cities with more trees stay cooler in summer. We measured surface heat in twelve districts over three months. Wind did not change the result.";

test("a version gets a name, and what is written after it is a version of its own", async () => {
  const a = await ok("POST", "/api/artifacts", { type: "doc", title: "Trees paper" });
  const b = `/api/artifacts/${a.id}/doc`;
  const put = (md) => ok("PUT", `${b}/tabs/t1`, { markdown: md });
  await put(`# Trees\n\n${PARA}\n`);
  let vs = await ok("GET", `${b}/versions`);
  assert.equal(vs.length, 1);
  assert.deepEqual(await ok("PATCH", `${b}/versions/${vs[0].id}`, { name: "  Handed   in " }), { id: vs[0].id, name: "Handed in" });
  // Within the same minute: without the name this write would have joined the version just named.
  await put(`# Trees\n\n${PARA.replace("twelve", "twelve inner-city")}\n`);
  vs = await ok("GET", `${b}/versions`);
  assert.equal(vs.length, 2, "the write after a named version makes a new one");
  assert.equal(vs[1].name, "Handed in");
  assert.ok(!vs[0].name);
  // The named one still holds the words it had.
  const named = await ok("GET", `${b}/versions/${vs[1].id}`);
  assert.match(named.md.t1, /in twelve districts/);
  // Its name taken off; too long a name is refused; an unknown version is a 404.
  assert.deepEqual(await ok("PATCH", `${b}/versions/${vs[1].id}`, { name: "" }), { id: vs[1].id });
  assert.ok(!(await ok("GET", `${b}/versions`))[1].name);
  assert.equal((await call("PATCH", `${b}/versions/${vs[1].id}`, { name: "x".repeat(81) })).status, 400);
  assert.equal((await call("PATCH", `${b}/versions/vnope`, { name: "x" })).status, 404);
});

test("thinning a full history never takes out a named version", () => {
  const t0 = Date.parse("2026-12-01T00:00:00Z");
  const index = Array.from({ length: 40 }, (_, i) => ({ id: "v" + i, at: new Date(t0 + i * 60000).toISOString(), author: { name: "You", kind: "person" } }));
  index[5].name = "Handed in";
  index[6].name = "Draft two";
  assert.ok(alone(index[5]));
  thin(index, 10, t0 + 30 * 86400000);
  assert.equal(index.length, 10);
  assert.ok(index.some((v) => v.name === "Handed in") && index.some((v) => v.name === "Draft two"));
  // Only named ones left between the first and the last: they all stay, over the limit.
  const all = Array.from({ length: 6 }, (_, i) => ({ id: "n" + i, at: new Date(t0 + i * 60000).toISOString(), name: "N" + i }));
  thin(all, 3, t0 + 86400000);
  assert.equal(all.length, 6);
});

test("a paragraph with a few words changed is one changed paragraph, its words marked", () => {
  const was = parseDoc(`# Trees\n\n${PARA}\n\nSensors on lamp posts.\n`);
  const now = parseDoc(`# Trees\n\n${PARA.replace("twelve", "twelve inner-city").replace("did not change the result", "changed the result only a little")}\n\nSensors on lamp posts, read every ten minutes.\n\nA new line about limits.\n`);
  const textOf = (b) => (Array.isArray(b.inl) ? readText(b.inl) : null);
  const plain = diffBlocks(was, now);
  // Before: the paragraph twice, struck and again.
  assert.equal(plain.filter((o) => o.op === "del").length, 2);
  const ops = pairBlocks(plain, textOf);
  assert.deepEqual(counted(ops), { changed: 2, added: 1, removed: 0 });
  assert.equal(saidOf(counted(ops)), "2 changed, 1 added");
  const p = ops.find((o) => o.op === "chg" && /Cities/.test(textOf(o.block)));
  assert.deepEqual(p.words.filter((w) => w.op !== "same").map((w) => `${w.op}:${w.text}`), ["add:inner-city ", "del:did not change", "add:changed", "add: only a little"]);
  // What it reads, put together again, is each text.
  assert.equal(p.words.filter((w) => w.op !== "add").map((w) => w.text).join(""), textOf(p.was));
  assert.equal(p.words.filter((w) => w.op !== "del").map((w) => w.text).join(""), textOf(p.block));
  // Punctuation is its own word: "posts." to "posts, read…" keeps "posts".
  const q = ops.find((o) => o.op === "chg" && /Sensors/.test(textOf(o.block)));
  assert.deepEqual(q.words.filter((w) => w.op !== "same").map((w) => `${w.op}:${w.text}`), ["add:, read every ten minutes"]);
});

test("a paragraph rewritten from scratch stays removed and added; another kind of block is never joined", () => {
  const was = parseDoc("One two three four five six.\n\n- a list line here\n");
  const now = parseDoc("Seven eight nine ten eleven.\n\n## a list line here\n");
  const ops = pairBlocks(diffBlocks(was, now), (b) => (Array.isArray(b.inl) ? readText(b.inl) : null));
  assert.deepEqual(counted(ops), { changed: 0, added: 2, removed: 2 });
  assert.equal(wordOps("a".repeat(1) + " b".repeat(5000), "c"), null, "too long to mark word by word");
});
