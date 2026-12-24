// A design system's colours by the keyboard (viewer/ds.js): a colour added, its name typed, Tab to its swatch and its
// value, a value typed and Return: each saved, and the focus stays in the row all the way, though the table is drawn
// again after each save (Tab landed on the page before, and Return threw the focus there). Real Chrome, real keys.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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

// A file let go on the bar above a design system (not only on its column) is added, not opened by the browser in place
// of the page; the line says where it went, with a way there.
test("a file dropped on a design system's top bar is added to its Assets, and the line says so", { skip, timeout: 90000 }, async () => {
  const dir = path.resolve(fs.mkdtempSync(path.join(os.tmpdir(), "or-ds-drop-")));      // (Chrome reads the dropped file by this path)
  try {
    const file = path.join(dir, "flour-list.csv"); fs.writeFileSync(file, "Item,Kg\nRye,5\n");
    await journey(async (J) => {
      const a = await J.call("/api/artifacts", { type: "ds", title: "Drop look" });
      await J.open(a.url);
      await J.until(`!!document.querySelector('[data-sec="colors"]')`, "the design system");
      const bar = await J.run(`(() => { const r = document.querySelector("#more-btn").getBoundingClientRect(); return [r.right + 200, r.top + r.height / 2]; })()`);
      const data = { items: [], files: [file], dragOperationsMask: 1 };
      for (const type of ["dragEnter", "dragOver", "drop"]) await J.b.send("Input.dispatchDragEvent", { type, x: bar[0], y: bar[1], data }, J.S);
      await J.toast(/Added 1 file to Assets/, "the line says it went to Assets");
      await J.until(`[...document.querySelectorAll(".toast .toast-action")].some((b) => b.textContent === "Show")`, "with a way there");
      assert.match(await J.run("location.pathname"), new RegExp(a.id), "the design system stays open");
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
