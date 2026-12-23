// A comment on a picture in a doc: kept as the picture's file and description (viewer/doc-art-edits.js anchorArt), found
// again by its file wherever the picture goes, by its description under the same heading when another file took its
// place, and never on another picture.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { parseDoc } from "../viewer/doc-md.js";
import { anchorSpan, locateSpan } from "../viewer/doc-edits.js";

const MD = "# Route\n\nThe ride starts at the station.\n\n![The hill](assets/hill.png)\n\n## Lunch\n\n![The cafe](assets/cafe.png)\n";

test("a picture's anchor is its file and its description", () => {
  const an = anchorSpan(parseDoc(MD), 2, 0, 2, 0);
  assert.deepEqual(an.art, { type: "image", src: "assets/hill.png" });
  assert.equal(an.quote, "The hill");
  assert.equal(an.under, "Route");
});

test("found by its file after lines go in above it, and by its description when another file took its place", () => {
  const an = anchorSpan(parseDoc(MD), 2, 0, 2, 0);
  assert.equal(locateSpan(parseDoc(MD.replace("The ride", "New line.\n\nThe ride")), an).bi, 3);
  assert.equal(locateSpan(parseDoc(MD.replace("assets/hill.png", "assets/x-hill2.png")), an).bi, 2);
  assert.equal(locateSpan(parseDoc(MD.replace("![The hill](assets/hill.png)", "![A new hill](assets/x-hill2.png)")), an), null, "neither its file nor its description: gone");
  // The same description under another heading is another picture.
  const other = MD.replace("![The hill](assets/hill.png)", "Words.").replace("![The cafe](assets/cafe.png)", "![The hill](assets/y.png)");
  assert.equal(locateSpan(parseDoc(other), an), null);
});

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());
async function j(method, p, body) {
  const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, v: await r.json().catch(() => null) };
}

test("the server keeps a comment on a picture, and an agent's write above it doesn't lose it", async () => {
  const a = (await j("POST", "/api/artifacts", { type: "doc", title: "Route" })).v, base = `/api/artifacts/${a.id}/doc`;
  assert.equal((await j("PUT", `${base}/tabs/t1`, { markdown: MD })).status, 200);
  const anchor = { tab: "t1", ...anchorSpan(parseDoc(MD), 2, 0, 2, 0) };
  const c = await j("POST", `/api/artifacts/${a.id}/comments`, { text: "Is this the right hill?", anchor, page: "t1" });
  assert.equal(c.status, 201, JSON.stringify(c.v));
  let t = (await j("GET", `/api/artifacts/${a.id}/comments`)).v.threads[0];
  assert.deepEqual(t.anchor.art, { type: "image", src: "assets/hill.png" });
  assert.equal(t.anchor.under, "Route");
  assert.equal((await j("POST", `${base}/tabs/t1/edits`, { edits: [{ after_heading: "Route", insert: "A word first." }], as: "agent", name: "Claude" })).status, 200);
  t = (await j("GET", `/api/artifacts/${a.id}/comments`)).v.threads[0];
  const md = (await j("GET", `${base}/tabs/t1`)).v.markdown;
  const at = locateSpan(parseDoc(md), t.anchor);
  assert.equal(parseDoc(md)[at.bi].src, "assets/hill.png");
});
