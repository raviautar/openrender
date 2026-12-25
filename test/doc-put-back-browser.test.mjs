// One part of an older version put back in today's doc (viewer/doc-side.js putBack, doc-editor.js putBlocks), as a
// sheet's Put these cells back: in the version, each paragraph, list, table or picture not in today's doc has Put back;
// it goes where it was (over the line it became since, else after the line before it then), the rest of today's doc
// as it is, one ⌘Z takes it out again. A list item brings its whole list. A real Chrome (test/journey-kit.mjs),
// made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

const V1 = "## Prices\n\nRye is 3.50 a loaf.\n\n| Loaf | Price |\n| --- | --- |\n| Rye | 3.50 |\n| Spelt | 4.20 |\n\nWe bake on:\n\n- Monday\n- Thursday\n\nThe end.\n";

test("from an older version: the table, then the list, then a paragraph put back where each was; ⌘Z takes one out", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "doc", title: "Bakery prices" });
    const doc = `/api/artifacts/${a.id}/doc`;
    await J.call(`${doc}/tabs/t1`, { markdown: V1 }, "PUT");
    // An agent takes out the table and the list and changes the first line; he adds a line at the end since.
    await J.call(`${doc}/tabs/t1/edits?as=agent&name=Claude`, { edits: [
      { find: "| Loaf | Price |\n| --- | --- |\n| Rye | 3.50 |\n| Spelt | 4.20 |\n\n", replace: "" },
      { find: "- Monday\n- Thursday\n\n", replace: "" },
      { find: "Rye is 3.50 a loaf.", replace: "Rye is 3.80 a loaf from May." },
    ] });
    const tab = async () => (await J.call(`${doc}/tabs/t1`)).markdown;
    assert.equal(await tab(), "## Prices\n\nRye is 3.80 a loaf from May.\n\nWe bake on:\n\nThe end.\n");
    await J.open(a.url);
    await J.until(`/Rye is 3\\.80 a loaf from May/.test(document.querySelector(".doc-editor")?.textContent || "")`, "the doc is open");
    await J.click(`[...document.querySelectorAll(".doc-editor .blk")].pop()`, "the last line");
    await J.key("End");
    await J.key("Enter");
    await J.type("Ask the mill.");
    await J.server(tab, (v) => /Ask the mill\./.test(v), "his line is saved");

    await J.menu("Version history");
    await J.until(`document.querySelectorAll(".dp-item.ver").length >= 2`, "two versions or more");
    await J.click(`[...document.querySelectorAll(".dp-item.ver")].at(-1)`, "the first version");
    await J.until(`!!document.querySelector(".doc-version .vb-put")`, "Put back on the parts not in today's doc");
    // Only those: the heading and "We bake on:" are in today's doc. (It opens compared with now: a changed line is today's, the
    // version's words marked in it; read here without the words added since and without what a screen reader is told.)
    const offered = await J.run(`[...document.querySelectorAll(".doc-version .blk")].filter((b) => b.querySelector(".vb-put")).map((b) => { if (b.querySelector("table")) return "table"; const c = b.cloneNode(true); c.querySelectorAll(".sr-only, .vb-put, ins.v-w").forEach((x) => x.remove()); return c.textContent.replace(/\\s+/g, " ").trim(); }).join(" | ")`);
    assert.equal(offered, "table | Rye is 3.50 a loaf. | Monday | Thursday");

    // The table: after "Rye ...", where it was.
    await J.run(`[...document.querySelectorAll(".doc-version .blk")].find((b) => b.querySelector("table")).querySelector(".vb-put").click()`);
    await J.toast(/The table is back where it was/, "said, with Undo");
    await J.server(tab, (v) => v === "## Prices\n\nRye is 3.80 a loaf from May.\n\n| Loaf | Price |\n| --- | --- |\n| Rye | 3.50 |\n| Spelt | 4.20 |\n\nWe bake on:\n\nThe end.\n\nAsk the mill.\n", "the table where it was, his line kept");
    assert.equal(await J.run(`!!document.querySelector(".doc-version:not([hidden])")`), false, "today's doc is shown again");
    // ⌘Z takes it out again, nothing else.
    await J.key("meta+z");
    await J.server(tab, (v) => v === "## Prices\n\nRye is 3.80 a loaf from May.\n\nWe bake on:\n\nThe end.\n\nAsk the mill.\n", "one ⌘Z, the table out again");

    // The list, from one of its items: both items, under "We bake on:".
    await J.menu("Version history");
    await J.click(`[...document.querySelectorAll(".dp-item.ver")].at(-1)`, "the first version");
    await J.until(`!!document.querySelector(".doc-version .vb-put")`, "Put back again");
    await J.run(`[...document.querySelectorAll(".doc-version .blk")].find((b) => /Thursday/.test(b.textContent)).querySelector(".vb-put").click()`);
    await J.toast(/The list is back where it was/, "said");
    await J.server(tab, (v) => v === "## Prices\n\nRye is 3.80 a loaf from May.\n\nWe bake on:\n\n- Monday\n- Thursday\n\nThe end.\n\nAsk the mill.\n", "the whole list, under its line");

    // The first line as it was: over the line it became.
    await J.menu("Version history");
    await J.click(`[...document.querySelectorAll(".dp-item.ver")].at(-1)`, "the first version");
    await J.until(`!!document.querySelector(".doc-version .vb-put")`, "Put back again");
    await J.run(`[...document.querySelectorAll(".doc-version .blk")].find((b) => /Rye is/.test(b.textContent) && b.querySelector(".vb-put[data-was]")).querySelector(".vb-put").click()`);
    await J.toast(/The paragraph is back in place of “Rye is 3\.80 a loaf from May/, "said, with the words it took the place of");
    await J.server(tab, (v) => v === "## Prices\n\nRye is 3.50 a loaf.\n\nWe bake on:\n\n- Monday\n- Thursday\n\nThe end.\n\nAsk the mill.\n", "over the line it became, not beside it");
  });
});
