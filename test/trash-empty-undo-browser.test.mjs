// The Trash emptied too early, with the wrong render in it: the line at the bottom undoes it for a few seconds, and
// only then is it deleted for good. Deleting one for good is the same. A real Chrome, real mouse (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("the Trash emptied too early: Undo brings it back; left alone, it goes for good after a few seconds", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "doc", title: "Bakery opening plan" });
    const { trashId } = await J.call(`/api/artifacts/${a.id}`, null, "DELETE");
    const inTrash = async () => (await J.call("/api/trash")).filter((t) => t.id === a.id).length;
    const empty = async () => {
      await J.click(`document.querySelector("#empty-trash")`, "Empty the Trash");
      await J.until(`/Once the line at the bottom goes, this can't be undone/.test(document.querySelector("dialog[open]")?.textContent || "")`, "it asks first, and says how long Undo lasts");
      await J.click(`[...document.querySelectorAll("dialog[open] button")].find((b) => /^Empty trash$/.test(b.textContent.trim()))`, "the question's Empty trash button");
      await J.toast(/Emptying the Trash: “Bakery opening plan” in a few seconds\. Leaving this page deletes it at once\./, "a line says so, with Undo");
    };
    await J.open("/trash");
    await J.until(`!!document.querySelector('[data-id="${trashId}"]')`, "the Trash shows it");

    await empty();
    assert.ok(!(await J.run(`!!document.querySelector('[data-id="${trashId}"]')`)), "gone from the list at once");
    await J.toastAction(/Emptying the Trash/, "Undo on the line");
    await J.toast(/“Bakery opening plan” is back in the Trash/, "it's back");
    await J.until(`!!document.querySelector('[data-id="${trashId}"]')`, "the Trash shows it again");
    await J.wait(11000);
    assert.equal(await inTrash(), 1, "nothing was deleted: it's still in the Trash");

    await empty();
    assert.equal(await inTrash(), 1, "not deleted yet while Undo is there");
    await J.server(inTrash, (n) => n === 0, "deleted for good once the few seconds are up", 15000);
    await J.toast(/Deleted 1 render for good/, "and then a line says it is gone", 5000);
  });
});
