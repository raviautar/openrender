// By keyboard alone round a sheet's page: Tab goes from cell to cell, F6 from the sheet to its panel, the tools, the tabs,
// the top bar and back, ⇧F6 the other way, each with the focus where it was. A real Chrome, real keys.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

const AT = `(() => { const e = document.activeElement; for (const [s, n] of [[".sx-sink", "sheet"], [".sx-pivot", "panel"], [".sx-dock", "tools"], [".sx-tabs", "tabs"], [".topbar, .subbar", "top"], ["#chat-panel", "chat"]]) if (e.closest(s)) return n; return e.tagName; })()`;
const row = (label) => `[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => (b.querySelector(".label")?.firstChild?.textContent || b.textContent).trim() === ${JSON.stringify(label)})`;

test("F6 round a sheet: panel, tools, tabs, top bar, sheet; ⇧F6 back; Escape in the panel closes it alone", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const id = (await J.call("/api/artifacts", { type: "sheet", title: "Costs" })).id;
    await J.call(`/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Item", "Cost"], ["Seeds", 40], ["Pots", 25], ["All", "=SUM(B2:B3)"]] }] });
    await J.open(`/a/${id}`, 1500);
    await J.click(`document.querySelector(".sx-name")`, "the name box"); await J.key("meta+a"); await J.type("B4"); await J.key("Enter");
    await J.until(`${AT} === "sheet"`, "the sheet has the keys");
    const round = async (key, n) => { const seen = []; for (let i = 0; i < n; i++) { await J.key(key); seen.push(await J.run(AT)); } return seen.join(" "); };
    assert.equal(await round("F6", 4), "tools tabs top sheet", "no panel open: past it");
    await J.key("shift+F10");
    await J.click(row("Follow the numbers"), "Follow the numbers");
    await J.click(row("Where it comes from"), "Where it comes from");
    await J.until(`!!document.querySelector(".sx-trace")`, "its panel");
    await J.run(`document.querySelector(".sx-sink").focus()`);
    assert.equal(await round("F6", 5), "panel tools tabs top sheet");
    assert.equal(await round("shift+F6", 5), "top tabs tools panel sheet");
    await J.key("F6");
    await J.key("Escape");
    await J.until(`!document.querySelector(".sx-trace") && ${AT} === "sheet"`, "Escape closes the panel and the sheet has the keys");
    await J.key("ArrowUp");
    await J.until(`document.querySelector(".sx-name").value === "B3"`, "an arrow goes on from the cell");
  });
});
