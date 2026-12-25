// The cells he selects in the open sheet are sent for his agent ("add vat here"), in words; nothing while the sheet has
// only just opened on A1. A real Chrome (test/journey-kit.mjs). Made-up figures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("the cells selected in the open sheet reach the server for the agent; not the first cell it opens on", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const made = await J.reimport("till.csv", Buffer.from("Item,Net,Qty\nRye loaf,4.50,12\nCoffee,2.80,41\n\nRent,1200,1\nPower,310,1\n"), "Till");
    const id = made.body.id;
    const picked = async () => (await J.call(`/api/artifacts/${id}/selected`)).items;
    await J.open(`/a/${id}`);
    await J.until(`document.querySelector(".sx-name")?.value === "A1"`, "the sheet opens on A1");
    await J.wait(1500);
    assert.deepEqual(await picked(), [], "nothing while only the first cell is");
    await J.click(`document.querySelector(".sx-name")`, "the name box"); await J.key("meta+a"); await J.type("A5:C6"); await J.key("Enter");
    const items = await J.server(picked, (l) => l.length === 1, "sent a moment after");
    assert.match(items[0], /^the cells A5:C6 on “Till” \([\w-]+\)$/);
  });
});

test("Return after a tab's new name ends there: the cell under it keeps what it has", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const { body: { id } } = await J.reimport("till.csv", Buffer.from("Item,Net\nRye loaf,4.50\n"), "Till");
    const sheet = async () => (await J.call(`/api/artifacts/${id}/sheet`));
    await J.open(`/a/${id}`);
    await J.until(`document.querySelector(".sx-name")?.value === "A1"`, "the sheet opens on A1");
    await J.click(`document.querySelector(".sx-tab.on .caret")`, "the tab's menu");
    await J.click(`[...document.querySelectorAll('[role="menuitem"]')].find((x) => /Rename tab/.test(x.textContent))`, "Rename tab");
    await J.until(`!!document.querySelector(".sx-tab-input")`, "its name open for typing");
    await J.type("January"); await J.key("Enter");
    await J.until(`/January/.test(document.querySelector(".sx-tab.on")?.textContent || "")`, "the new name");
    await J.wait(200);
    await J.key("ArrowDown"); await J.key("ArrowDown");
    await J.until(`document.querySelector(".sx-name")?.value === "A3"`, "the arrows go on from A1, with no cell open for typing");
    assert.match(JSON.stringify(await sheet()), /"Item"/);
  });
});
