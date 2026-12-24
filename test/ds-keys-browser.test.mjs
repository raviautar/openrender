// A design system's colours by the keyboard (viewer/ds.js): a colour added, its name typed, Tab to its swatch and its
// value, a value typed and Return: each saved, and the focus stays in the row all the way, though the table is drawn
// again after each save (Tab landed on the page before, and Return threw the focus there). Real Chrome, real keys.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("a design system's colour named and given a value by keys, the focus kept through each save", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "ds", title: "Bakery look" });
    await J.open(a.url);
    await J.until(`!!document.querySelector('[data-sec="colors"]')`, "the colours");
    await J.click(`[...document.querySelectorAll('[data-sec="colors"] button')].find((b) => b.textContent.trim() === "Add")`, "Add a colour");
    await J.until(`document.activeElement?.matches(".ds-nm")`, "its name, ready to type");
    const focus = () => J.run(`(() => { const e = document.activeElement; return [e.className, e.closest("tr")?.dataset.row || null]; })()`);
    await J.type("crust");
    await J.key("Tab");
    await J.until(`document.activeElement?.closest("tr")?.dataset.row === "crust"`, "Tab stays in the renamed row");
    assert.deepEqual(await focus(), ["ds-sw", "crust"], "Tab goes from the name to its swatch");
    await J.key("Tab");
    assert.deepEqual(await focus(), ["ds-hex", "crust"], "and to its value");
    await J.run(`document.activeElement.select()`);
    await J.type("c2410c");
    await J.key("Enter");
    await J.until(`document.querySelector('[data-row="crust"] .ds-hex')?.value === "#C2410C"`, "the value saved and shown");
    await J.wait(600);
    assert.deepEqual(await focus(), ["ds-hex", "crust"], "Return keeps the focus on the value");
    await J.key("Tab");
    assert.equal((await focus())[1], "crust", "and Tab goes on in the row");
  });
});
