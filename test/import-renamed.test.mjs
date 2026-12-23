// A text file renamed to .pptx: one plain line saying it isn't a PowerPoint file, and nothing made (WALKS.md 39). Before,
// it was read as a design's .zip and said "this isn't a .zip file".
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";

const S = await startServer({ watch: false, browser: null });
after(() => S.stop());

test("a text file named list.pptx is refused as not a PowerPoint file, and no deck is made", async () => {
  const before = (await (await fetch(S.url + "/api/artifacts")).json()).length;
  const r = await fetch(S.url + "/api/artifacts/import?file=list.pptx", { method: "POST", body: "Shopping list\n- bread\n- apples\n" });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error, "The file list.pptx isn't a PowerPoint file. It may be another kind of file given a PowerPoint name.");
  assert.equal((await (await fetch(S.url + "/api/artifacts")).json()).length, before);
});
