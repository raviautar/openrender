// The doc's tab open in this window is deleted in another window (or by an agent): the page goes to another tab and
// says which went, with Undo on the line (test/doc-tab-undo-browser has the rest).
// A real Chrome (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("a doc's tab deleted in another window: this one says so, with the way back", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "doc", title: "Bakery notes" });
    const tab = await J.call(`/api/artifacts/${a.id}/doc/tabs`, { title: "Prices" });
    await J.call(`/api/artifacts/${a.id}/doc/tabs/${tab.tab}`, { markdown: "Rye 3.50\n" }, "PUT");
    await J.open(`${a.url}#tab=${tab.tab}`);
    await J.until(`/Rye 3\\.50/.test(document.querySelector(".doc-editor")?.textContent || "")`, "the Prices tab is open");
    await J.call(`/api/artifacts/${a.id}/doc/tabs/${tab.tab}`, null, "DELETE");
    await J.toast(/“Prices” was deleted in another window/, "it says the tab went");
    assert.equal(await J.run(`location.hash`), "#tab=t1", "another tab is open");
    await J.toastAction(/was deleted in another window/, "Undo on the line");
    await J.until(`/Rye 3\\.50/.test(document.querySelector(".doc-editor")?.textContent || "") && location.hash === "#tab=${tab.tab}"`, "it is back and open, its words as they were");
  });
});

test("a slide shown here, deleted in another window: this one says so, and Version history opens from that line", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "slides", title: "Loaves review" });
    const add = (html) => J.call(`/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.add", html }] });
    await add(`<h1>Rye</h1>`);
    await add(`<h1>Spelt</h1>`);
    const deck = (await J.call(`/api/artifacts/${a.id}/deck`)).deck;
    const second = deck.slides[1].id;
    await J.open(`${a.url}#slide-${second}`);
    await J.until(`location.hash === "#slide-${second}" && !!document.querySelector("#strip li.on, .strip li.on, li.on")`, "slide 2 is shown");
    await J.call(`/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.remove", slide: second }] });
    await J.toast(/Slide 2 was deleted somewhere else\. Version history has it\./, "it says the slide went, and where it is now");
    await J.toastAction(/was deleted somewhere else/, "Version history on the line");
    await J.until(`!!document.querySelector(".vh-panel")`, "Version history opens");
  });
});
