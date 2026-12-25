// A deleted doc tab comes back (lib/docs.mjs restoreTab, viewer/doc.js): deleted here from the tab list, ⌘Z brings it
// back where it stood, its words, its comment and its suggestion on it again; Undo on the line does the same; deleted
// by an agent, the line names the agent and has Undo. No question before it goes. A real Chrome (test/journey-kit.mjs),
// made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("a tab deleted here comes back with ⌘Z and with Undo; one an agent deleted, with Undo", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "doc", title: "Bakery plan" });
    const doc = `/api/artifacts/${a.id}/doc`;
    await J.call(`${doc}/tabs/t1`, { markdown: "The plan.\n" }, "PUT");
    const prices = (await J.call(`${doc}/tabs`, { title: "Prices" })).tab;
    await J.call(`${doc}/tabs/${prices}`, { markdown: "Rye is 3.50 a loaf.\n" }, "PUT");
    const notes = (await J.call(`${doc}/tabs`, { title: "Notes" })).tab;
    await J.call(`${doc}/tabs/${notes}`, { markdown: "Call the mill.\n" }, "PUT");
    await J.call(`/api/artifacts/${a.id}/comments`, { text: "Too cheap?", anchor: { tab: prices, quote: "3.50" }, page: prices });
    await J.call(`${doc}/tabs/${prices}/edits?as=agent&name=Claude`, { edits: [{ find: "3.50", replace: "3.80" }], suggest: true });
    // The focus on a tab in the list of tabs (opened by its button when it isn't open).
    const onTab = async (tid) => {
      if (!(await J.run(`!!document.querySelector('.ol-tab[data-tab="${tid}"] .ol-name')`))) await J.click(`document.querySelector("#doc-outline-btn")`, "the tabs button");
      await J.until(`!!document.querySelector('.ol-tab[data-tab="${tid}"] .ol-name')`, "the tab in the list");
      await J.run(`document.querySelector('.ol-tab[data-tab="${tid}"] .ol-name').focus()`);
    };
    const order = async () => (await J.call(doc)).tabs.map((t) => t.title).join(",");
    assert.equal(await order(), "Tab 1,Prices,Notes");

    await J.open(`${a.url}#tab=${prices}`);
    await J.until(`/Rye is 3\\.50/.test(document.querySelector(".doc-editor")?.textContent || "")`, "the Prices tab is open");
    await J.until(`!!document.querySelector(".dm.cm") && !!document.querySelector("ins.sg")`, "its comment and its suggestion show");
    // Deleted from the tab list with the Delete key: no question, a line with Undo.
    await onTab(prices);
    await J.key("Delete");
    await J.toast(/“Prices” deleted/, "the line says it went");
    assert.equal(await J.run(`!!document.querySelector("dialog[open]")`), false, "nothing asked first");
    await J.server(order, (v) => v === "Tab 1,Notes", "the tab is gone on the server");
    // ⌘Z, with the focus still on the tab list.
    await J.key("meta+z");
    await J.server(order, (v) => v === "Tab 1,Prices,Notes", "⌘Z brings it back in its place");
    await J.until(`/Rye is 3\\.50/.test(document.querySelector(".doc-editor")?.textContent || "") && location.hash === "#tab=${prices}"`, "it is open again, its words as they were");
    await J.until(`!!document.querySelector(".dm.cm") && !!document.querySelector("ins.sg")`, "its comment and its suggestion are on it again");
    await J.toast(/“Prices” is back/, "said");
    assert.equal(await J.run(`[...document.querySelectorAll(".toast")].some((t) => /“Prices” deleted/.test(t.textContent))`), false, "the line with Undo went with it");

    // Deleted again, then Undo on the line.
    await onTab(prices);
    await J.key("Delete");
    await J.toast(/“Prices” deleted/, "the line again");
    await J.toastAction(/“Prices” deleted/, "Undo on the line");
    await J.server(order, (v) => v === "Tab 1,Prices,Notes", "Undo brings it back in its place");

    // Typed in another tab after a deletion, ⌘Z takes the typing back first, then the tab.
    await onTab(notes);
    await J.key("Delete");
    await J.server(order, (v) => v === "Tab 1,Prices", "Notes is gone");
    await J.click(`[...document.querySelectorAll(".doc-editor .blk")].pop()`, "the words");
    await J.key("End");
    await J.type(" Today.");
    await J.key("meta+z");
    await J.until(`!/Today\\./.test(document.querySelector(".doc-editor").textContent)`, "the typing went first");
    assert.equal(await order(), "Tab 1,Prices", "and the tab not yet");
    await J.key("meta+z");
    await J.server(order, (v) => v === "Tab 1,Prices,Notes", "then the tab");

    // An agent deletes the tab open here: the line names it, Undo brings it back.
    await J.open(`${a.url}#tab=${prices}`);
    await J.until(`/Rye is 3\\.50/.test(document.querySelector(".doc-editor")?.textContent || "")`, "Prices open");
    await J.call(`${doc}/tabs/${prices}?as=agent&name=Claude`, null, "DELETE");
    await J.toast(/“Prices” was deleted by Claude/, "the line says who");
    await J.toastAction(/was deleted by Claude/, "Undo on the line");
    await J.server(order, (v) => v === "Tab 1,Prices,Notes", "back in its place");
    await J.until(`/Rye is 3\\.50/.test(document.querySelector(".doc-editor")?.textContent || "") && !!document.querySelector(".dm.cm")`, "open again, with its comment");
  });
});
