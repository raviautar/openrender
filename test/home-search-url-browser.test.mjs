// Your renders: the words searched are in the address, so a reload (or the link sent on) shows the same search; Escape
// takes them out again. A reload lost the search before. A real Chrome, real keys (test/journey-kit.mjs). Made-up names.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("a search on Your renders stays through a reload, from the address", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    for (const title of ["Flour suppliers", "Oven rota", "Proving times"]) await J.call("/api/artifacts", { type: "doc", title });
    await J.open("/");
    await J.click(`document.querySelector("#btn-search")`, "Search");
    await J.type("flour");
    await J.until(`location.search === "?q=flour"`, "the words are in the address");
    const shown = () => J.run(`[...document.querySelectorAll("#results [data-id]")].map((x) => x.textContent).join(" | ")`);
    await J.until(`[...document.querySelectorAll("#results [data-id]")].length === 1`, "one render found");
    await J.run(`(window.__before = 1)`);      // (the page before the reload, which shows the same)
    await J.b.send("Page.reload", {}, J.S);
    await J.until(`!window.__before && document.querySelector("#search")?.value === "flour" && [...document.querySelectorAll("#results [data-id]")].length === 1 && /Flour suppliers/.test(document.querySelector("#results [data-id]").textContent)`, "after a reload the same search shows");
    assert.match(await shown(), /Flour suppliers/);
    await J.click(`document.querySelector("#search")`, "the search box");
    await J.key("Escape");
    await J.until(`location.search === "" && [...document.querySelectorAll("#results [data-id]")].length >= 3`, "Escape takes the words out of the address and shows all");
  });
});
