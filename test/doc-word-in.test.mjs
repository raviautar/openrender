// A Word file into the doc that is open (round 12, beside Claude Artifacts, where one can bring a Word file into an open
// doc): the server gives its words as Markdown and keeps its pictures in the doc under names of their own, so a
// picture already there isn't written over; the page puts the words where the person wants them (doc.js wordIn).

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { parseDoc } from "../viewer/doc-md.js";
import { docx } from "../lib/docx.mjs";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());
const j = async (method, p, body, raw = false) => {
  const r = await fetch(S.url + p, { method, headers: body && !raw ? { "content-type": "application/json" } : {}, body: body ? (raw ? body : JSON.stringify(body)) : undefined });
  const v = await r.json();
  if (!r.ok) throw Object.assign(new Error(v.error), { status: r.status });
  return v;
};

test("a Word file's words for the open doc, its pictures kept beside the doc's own, nothing in the doc changed yet", async () => {
  const { id } = await j("POST", "/api/artifacts", { type: "doc", title: "Plan" });
  await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: "# Plan\n\nOurs.\n" });
  // The doc already has a picture by the name Word's file uses.
  const mine = Buffer.from(png); mine[mine.length - 5] ^= 1;
  await fetch(`${S.url}/api/artifacts/${id}/files/assets/picture1.png`, { method: "PUT", body: mine });
  const word = docx("Bake sale", parseDoc("## Bake sale\n\nBring a **cake**.\n\n![A cake](assets/cake.png)\n\n| Who | What |\n| --- | --- |\n| Sam | Scones |\n"), { image: (s) => (s === "assets/cake.png" ? { data: png, ext: "png", w: 40, h: 30 } : null) });
  const r = await j("POST", `/api/artifacts/${id}/doc/word`, word, true);
  assert.match(r.markdown, /## Bake sale/);
  assert.match(r.markdown, /Bring a \*\*cake\*\*\./);
  assert.match(r.markdown, /\| Sam \| Scones \|/);
  const src = /<img src="(assets\/[^"]+)" alt="A cake"/.exec(r.markdown)?.[1];
  assert.equal(src, "assets/picture1-2.png");
  assert.ok(r.words >= 6);
  // Its picture is there, and the doc's own is as it was.
  assert.deepEqual(Buffer.from(await (await fetch(`${S.url}/api/artifacts/${id}/files/${src}`)).arrayBuffer()), png);
  assert.deepEqual(Buffer.from(await (await fetch(`${S.url}/api/artifacts/${id}/files/assets/picture1.png`)).arrayBuffer()), mine);
  // The doc's words are the page's to change.
  assert.equal((await j("GET", `/api/artifacts/${id}/doc/tabs/t1`)).markdown, "# Plan\n\nOurs.\n");
});

test("not a Word file: refused, with what it wants", async () => {
  const { id } = await j("POST", "/api/artifacts", { type: "doc", title: "Plan" });
  await assert.rejects(j("POST", `/api/artifacts/${id}/doc/word`, Buffer.from("hello"), true), (e) => e.status === 400 && /isn't a Word file/.test(e.message));
});
