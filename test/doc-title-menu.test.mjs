// A doc's title menu opens, with Version history and Export in it, and a click on a heading in the outline goes there
// (viewer/doc.js moreMenu and the outline). Both asked whether the screen is a touch screen, and that question was set
// up after the page had been handed over, so each threw instead.

import { test } from "node:test";
import assert from "node:assert/strict";
import { openPage, $ } from "./doc-page.mjs";
import { document, tick, fire } from "./doc-dom.mjs";

const rows = () => document.querySelectorAll(".menu button").map((b) => b.textContent.replace(/\s+/g, " ").trim());

test("the title menu of a doc opens, with Version history and Export", async () => {
  const page = await openPage({ md: { t1: "# Plan\n\nWords here.\n" } });
  page.moreMenu($("#more-btn"), {});
  await tick(10);
  const all = rows();
  assert.ok(all.some((r) => r.startsWith("Version history")), all.join(" | "));
  assert.ok(all.some((r) => r.startsWith("Export")), all.join(" | "));
  for (const m of document.querySelectorAll(".menu")) m.remove();
});

test("a mouse click on a tab or a heading in the outline goes there without an error", async () => {
  const errors = [], catchIt = (e) => errors.push(e);
  process.on("unhandledRejection", catchIt);
  try {
    await openPage({ md: { t1: "# Plan\n\nWords.\n\n## Costs\n\nMore words.\n", t2: "Other\n" }, names: { t1: "One", t2: "Two" } });
    $("#doc-outline-btn").click();
    await tick(20);
    const head = document.querySelectorAll(".ol-h").find((b) => /Costs/.test(b.textContent));
    assert.ok(head, "the outline lists the heading");
    fire(head, "click", { detail: 1 });
    await tick(40);
    if (!document.querySelector(".ol-name")) { $("#doc-outline-btn").click(); await tick(20); }
    const two = document.querySelectorAll(".ol-name").find((b) => b.textContent.trim() === "Two");
    assert.ok(two, "the outline lists the second tab");
    fire(two, "click", { detail: 1 });
    await tick(40);
    assert.deepEqual(errors.map((e) => e.message), []);
  } finally { process.off("unhandledRejection", catchIt); }
});
