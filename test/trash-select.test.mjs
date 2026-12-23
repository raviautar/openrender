// Several renders at once in the Trash: pick them, restore them together (Undo puts them back in the Trash), or delete
// them for good with one question that says how many.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { openHome, until, button } from "./home-harness.mjs";

let P;
before(async () => {
  P = await openHome("/trash", async (call) => {
    const made = [];
    for (const t of ["One", "Two", "Three", "Four", "Five"]) {
      const a = await call("POST", "/api/artifacts", { type: "doc", title: t });
      await call("DELETE", `/api/artifacts/${a.id}`);
      made.push(a);
    }
    return made;
  });
  await until(() => P.titles().length === 5, "the Trash");
});
after(() => P.stop());

const box = (title) => P.$$("#results .pick").find((b) => b.getAttribute("aria-label") === `Select ${title}`);
const bar = () => P.$("#pick-bar");
const picked = () => P.$$("#results .pick").filter((b) => b.getAttribute("aria-checked") === "true").map((b) => b.getAttribute("aria-label").slice(7));
const toastSays = (re) => P.$$(".toast").some((t) => re.test(t.textContent));

test("restore several at once; Undo puts them all back in the Trash", async () => {
  const order = P.titles();
  P.click(box(order[0]));
  P.click(box(order[2]), { shiftKey: true });
  assert.deepEqual(picked().sort(), order.slice(0, 3).sort());
  assert.match(bar().textContent, /3 selected/);
  assert.ok(!button(bar(), "Delete") || button(bar(), "Delete for good"), "no plain Delete in the Trash");
  P.click(button(bar(), "Restore"));
  await until(() => toastSays(/^Restored 3 renders/), "one toast");
  await until(() => P.titles().length === 2, "them out of the Trash");
  assert.equal((await P.call("GET", "/api/artifacts")).filter((a) => order.slice(0, 3).includes(a.title)).length, 3);
  P.click(P.$$(".toast-action").pop());
  await until(() => toastSays(/^Moved 3 renders back to the Trash/), "the undo");
  await until(() => P.titles().length === 5, "them back in the Trash");
});

test("delete several for good: asked once, with how many; Cancel keeps them", async () => {
  await until(() => P.titles().length === 5 && !P.$("dialog[open]"), "the Trash");
  P.click(box("One"));
  P.click(box("Two"));
  P.click(button(bar(), "Delete for good"));
  let d = P.$$("dialog.oa-dialog");
  assert.equal(d.length, 1);
  assert.match(d[0].textContent, /Delete 2 renders for good\?/);
  assert.match(d[0].textContent, /be undone/);
  P.click(button(d[0], "Cancel"));
  await new Promise((r) => setTimeout(r, 60));
  assert.equal((await P.call("GET", "/api/trash")).length, 5);
  P.click(button(bar(), "Delete for good"));
  d = P.$("dialog.oa-dialog");
  P.click(button(d, "Delete 2 for good"));
  await until(() => toastSays(/^Deleted 2 renders for good/), "the toast");
  await until(() => P.titles().length === 3, "them gone");
  assert.equal((await P.call("GET", "/api/trash")).length, 3);
  assert.ok(!P.$$(".toast").some((t) => t.textContent.startsWith("Deleted 2") && t.querySelector(".toast-action")), "no Undo for good");
});
