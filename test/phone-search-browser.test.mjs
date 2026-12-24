// Inside a render in a window 390 wide (a phone, or a narrow window with a mouse), where the bar has no room for the
// search button, ··· starts with Search every render, which opens the same search; at 1440 the bar has it and ··· doesn't.
// A real Chrome, real mouse (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

for (const [w, h] of [[390, 844], [1440, 900]]) {
  test(`search every render from inside a render, ${w} wide`, { skip, timeout: 90000 }, async () => {
    await journey(async (J) => {
      const doc = await J.call("/api/artifacts", { type: "doc", title: "Bread notes" });
      const sheet = (await J.reimport("rolls.csv", Buffer.from("Roll,Count\nPoppy,4\n"), "Rolls")).body;
      for (const a of [doc, { ...sheet, url: `/a/${sheet.id}` }]) {
        await J.open(a.url);
        await J.click(`document.querySelector("#more-btn")`, "···");
        await J.until(`document.querySelector(".menu [role^=menuitem]")`, "··· opens");
        const rows = await J.run(`[...document.querySelectorAll(".menu:not(.sub) [role^=menuitem]")].map((b) => b.textContent.trim())`);
        if (w > 760) { assert.ok(!rows.includes("Search every render"), `the bar has it, ··· doesn't: ${rows}`); await J.key("Escape"); continue; }
        assert.equal(rows[0], "Search every render", `first under ···: ${rows}`);
        await J.click(`[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => b.textContent.trim() === "Search every render")`, "Search every render");
        await J.until(`[...document.querySelectorAll("dialog[open]")].some((d) => d.querySelector("input"))`, "the search opens");
        await J.type("Rolls");
        await J.until(`[...document.querySelectorAll("dialog[open]")].some((d) => d.textContent.includes("Rolls"))`, "and finds the render");
        await J.key("Escape");
      }
    }, { width: w, height: h });
  });
}
