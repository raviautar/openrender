// A doc's title menu opens, with Version history and Export in it, and a click on a heading in the outline goes there
// (viewer/doc.js moreMenu and the outline). Both asked whether the screen is a touch screen, and that question was set
// up after the page had been handed over, so each threw instead.

import { test } from "node:test";
import assert from "node:assert/strict";
import { openPage, $ } from "./doc-page.mjs";
import { document, tick, fire } from "./doc-dom.mjs";
import { menu } from "./title-menu.mjs";

const rows = () => document.querySelectorAll(".menu button").map((b) => b.textContent.replace(/\s+/g, " ").trim());

test("the title menu of a doc opens, with Version history, Export as a list of files and Hand off to an agent", async () => {
  const page = await openPage({ md: { t1: "# Plan\n\nWords here.\n" } });
  page.moreMenu($("#more-btn"), await menu());
  await tick(10);
  const all = rows();
  assert.ok(all.some((r) => r.startsWith("Version history")), all.join(" | "));
  assert.ok(all.some((r) => r.startsWith("Export")), all.join(" | "));
  // as a deck's: Hand off to an agent, and Export a list of files (the window for the paper at its end)
  assert.ok(all.includes("Hand off to an agent"), all.join(" | "));
  const ex = document.querySelectorAll(".menu button").find((b) => b.textContent.trim().startsWith("Export"));
  fire(ex, "click"); await tick(10);
  const sub = rows();
  for (const k of ["Word (.docx)", "Markdown (.md)", "HTML", "Plain text", "Paper…"]) assert.ok(sub.some((r) => r.startsWith(k)), `${k}: ${sub.join(" | ")}`);
  assert.equal(document.querySelector("dialog.doc-export"), null, "no window before Paper…");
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
