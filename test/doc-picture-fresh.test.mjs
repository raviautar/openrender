// A picture written over while a doc is open (an agent's `openrender put`, a version restored) shows as it is now: the
// browser keeps its own copy of a picture by its address, so the page gives it a new one. The page with a pretend
// server (doc-page.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openPage, $ } from "./doc-page.mjs";
import { tick } from "./doc-dom.mjs";

const src = () => $(".doc-editor img")?.getAttribute("src");

test("a picture written over elsewhere loads again: by its own change, and by a restored version's list of files", async () => {
  const page = await openPage({ md: { t1: "A square follows.\n\n![A square](assets/square.png)\n\nThe end.\n" } });
  assert.equal(src(), "/a/x/files/assets/square.png");
  await page.onChange("assets/square.png", { by: "agent" });
  const first = src();
  assert.match(first, /^\/a\/x\/files\/assets\/square\.png\?v=\d+$/);
  await tick(5);
  await page.onChange("doc.json", { files: ["doc.json", "assets/square.png"], version: "v2", restored: "v1" });
  assert.match(src(), /^\/a\/x\/files\/assets\/square\.png\?v=\d+$/);
  assert.notEqual(src(), first, "a second change is a new address again");
  // Another picture's change leaves this one alone.
  const now = src();
  await page.onChange("assets/other.png", {});
  assert.equal(src(), now);
});
