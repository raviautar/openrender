// An open doc on the hosted site, which asks every few seconds whether anything changed: the doc, its tab and its
// suggestions are read again only once the render's updatedAt moved on (refreshIfChanged), as a design's canvas is.
// The page with a pretend server (doc-page.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openPage, $ } from "./doc-page.mjs";
import { tick } from "./doc-dom.mjs";

test("read again every few seconds, a doc fetches its words only once the render changed", async () => {
  const page = await openPage({ md: { t1: "# Plan\n\nWe meet at noon.\n" } });
  const was = globalThis.fetch;
  let reads = 0;
  globalThis.fetch = (url, o = {}) => { if ((o.method || "GET") === "GET" && /\/doc(\/tabs\/[^/]+|\/suggestions)?(\?|$)/.test(String(url))) reads++; return was(url, o); };
  try {
    await page.refreshIfChanged("u1");
    const first = reads;
    assert.ok(first >= 2, `the first time it reads (${first})`);
    for (let i = 0; i < 5; i++) await page.refreshIfChanged("u1");
    assert.equal(reads, first, "the same updatedAt: nothing fetched");
    page.S.md.t1 = "# Plan\n\nWe meet at one o'clock.\n";
    await page.refreshIfChanged("u2");
    await tick(60);
    assert.ok(reads > first, "another updatedAt: read again");
    assert.match($(".doc-editor").textContent, /one o'clock/, "and the change shows");
    const now = reads;
    await page.refreshIfChanged();
    assert.ok(reads > now, "without an updatedAt it reads, as before");
  } finally { globalThis.fetch = was; }
});
