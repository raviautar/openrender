// A doc that came in from a Word file whose headings were numbered shows them numbered as Word did ("1.", "1.2"), and
// one that didn't shows no numbers. Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openPage } from "./doc-page.mjs";
import { document } from "./doc-dom.mjs";

test("Word's heading numbers: a counter per numbered level, the lower ones starting again under each", async () => {
  await openPage({ md: { t1: "# Goals\n\nWords.\n\n## Scope\n\n# Costs\n" }, word: { headNum: ["%1.", "%1.%2"] } });
  const css = document.getElementById("doc-head-num")?.textContent || "";
  assert.match(css, /\.blk\[data-type="h1"\] \{ counter-increment: dh1; counter-reset: dh2 dh3 dh4 dh5 dh6; \}/);
  assert.match(css, /\.blk\[data-type="h1"\] > \.tx:not\(\.empty\)::before \{ content: counter\(dh1\) "\." " ";/);
  assert.match(css, /\.blk\[data-type="h2"\] > \.tx:not\(\.empty\)::before \{ content: counter\(dh1\) "\." counter\(dh2\) " ";/);
  assert.doesNotMatch(css, /data-type="h3"/);
});

test("a doc that didn't come from a numbered Word file has no heading numbers", async () => {
  await openPage({ md: { t1: "# Goals\n" } });
  assert.equal(document.getElementById("doc-head-num"), null);
});
