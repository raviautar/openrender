// In a real Chrome with real keys (test/journey-kit.mjs):
//   A list: with the caret in one item, ⇧⌘7 (or 8, 9) changes the whole list at that level, its deeper items as they
//   were and a list of another kind next to it too; one Undo takes it back. With some items picked, only those.
//   A table's total row, from its menu (F6 in a cell opens it): its last row adds up each column of amounts, in the
//   column's own way of writing them, and follows the cells as they are typed; a row put in from the last cell goes
//   above it; it is in the Markdown as {total=on}, and added up again when another writer changes a figure.
//   Undo right after Tab put in a row takes only that row. A figure made words: its column's total goes.
//   A picture picked by keys: Return describes it, and then it is picked again; ⌘↓ from it goes to the doc's end.
// Made-up words. Needs a Mac and Chrome (skipped without them).
import { test } from "node:test";
import { journey, skip } from "./journey-kit.mjs";

test("a list changes kind as a whole; a table's total row follows its cells", { skip, timeout: 180000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "doc", title: "Decision" });
    const LIST = "Intro.\n\n- Soil\n- Water\n  - Rain barrel\n- Shade\n- [ ] Ask the council\n\nEnd.\n";
    await J.call(`/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: LIST }, "PUT");
    const md = async () => (await J.call(`/api/artifacts/${a.id}/doc/tabs/t1`)).markdown;
    const blk = (re) => `[...document.querySelectorAll(".doc-editor .blk")].find((b) => ${re}.test(b.textContent))`;
    await J.open(a.url, 1200);

    // The caret in one item: the whole list at that level, the deeper item and the checklist under it as they were.
    await J.click(blk(/^Water/), "an item", { at: { dx: -3, dy: 10 } });
    await J.key("End");
    await J.key("meta+shift+7");
    await J.server(md, (m) => /1\. Soil\n2\. Water\n {3}- Rain barrel\n3\. Shade\n\n?- \[ \] Ask the council/.test(m), "the whole list numbered, its deeper item and the checklist as they were");
    await J.wait(700);
    await J.key("meta+z");
    await J.server(md, (m) => m === LIST, "one Undo takes it back");
    // Two items picked: only those.
    await J.click(blk(/^Soil/), "the first item", { at: { dx: -3, dy: 10 } });
    await J.key("Home");
    await J.key("shift+ArrowDown");
    await J.key("meta+shift+7");
    await J.server(md, (m) => /1\. Soil\n2\. Water\n {3}- Rain barrel\n\n?- Shade/.test(m), "with items picked, only those change");
    await J.wait(700);
    await J.key("meta+z");
    await J.server(md, (m) => m === LIST, "and Undo");

    // A total row from the table's menu, keys only.
    const T = "Before.\n\n| Item | Cost | Note |\n| --- | --- | --- |\n| Seeds | £40 | spring |\n| Tools | £1,120.50 | |\n\nAfter.\n";
    await J.call(`/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: T }, "PUT");
    await J.open(a.url, 1200);
    await J.click(`[...document.querySelectorAll(".doc-editor td .tx")].find((c) => c.textContent === "Seeds")`, "a cell");
    await J.key("F6");
    await J.click(`[...document.querySelectorAll(".menu button")].find((b) => /^Total row/.test(b.textContent.trim()))`, "the table's menu has Total row");
    await J.server(md, (m) => m.includes("| Tools | £1,120.50 | |\n| **Total** | **£1,160.50** | |\n{total=on}"), "a total row, added up as the column writes its amounts");
    // Typed into a figure: the total follows at once, on the page and in what is kept.
    await J.click(`[...document.querySelectorAll(".doc-editor td .tx")].find((c) => c.textContent === "£40")`, "a figure");
    await J.key("End");
    await J.type("0");
    await J.until(`[...document.querySelectorAll(".doc-editor tr.total .tx.sum")].some((c) => c.textContent === "£1,520.50")`, "the total on the page follows as it is typed");
    await J.server(md, (m) => m.includes("| **Total** | **£1,520.50** | |"), "and is kept");
    // Tab from the last cell before the total: a new row above it, the total last.
    await J.click(`[...document.querySelectorAll(".doc-editor td .tx")].find((c) => c.textContent === "£1,120.50")`, "Tools' figure");
    await J.key("Tab");
    await J.key("Tab");
    await J.type("Fence");
    await J.key("Tab");
    await J.type("£80");
    await J.server(md, (m) => m.includes("| Fence | £80 | |\n| **Total** | **£1,600.50** | |"), "a row put in above the total, added in");
    // Return in the last row of figures: a row above the total; Return again in it, still empty, leaves the table.
    await J.key("Enter");
    await J.key("Enter");
    await J.type("Done.");
    await J.server(md, (m) => m.includes("| Fence | £80 | |\n| **Total** | **£1,600.50** | |\n{total=on}\n\nDone."), "Return twice leaves the table under it, its total last");
    // Undo right after Tab put in a row: only that row goes, not the words typed in the row before it.
    await J.click(`[...document.querySelectorAll(".doc-editor td .tx")].find((c) => c.textContent === "£80")`, "Fence's figure");
    await J.key("Tab");
    await J.type("posts");
    await J.key("Tab");
    await J.server(md, (m) => /\| Fence \| £80 \| posts \|\n\| \| \| \|\n\| \*\*Total/.test(m), "Tab from the last cell put in a row");
    await J.key("meta+z");
    await J.server(md, (m) => m.includes("| Fence | £80 | posts |\n| **Total** | **£1,600.50** | |"), "one Undo takes away the new row, and only it");
    // A figure made words: that column's total goes (it isn't left at the sum of figures no longer there).
    await J.click(`[...document.querySelectorAll(".doc-editor td .tx")].find((c) => c.textContent === "£80")`, "Fence's figure");
    await J.key("End");
    await J.type(" or so");
    await J.until(`!document.querySelector(".doc-editor tr.total .tx.sum") && [...document.querySelectorAll(".doc-editor tr.total .tx")][1]?.textContent === "" && [...document.querySelectorAll(".doc-editor tr.total .tx")][1]?.isContentEditable`, "the total of a column with words in it goes, and the cell can be typed in");
    await J.key("Backspace", { times: 6 });
    await J.until(`[...document.querySelectorAll(".doc-editor tr.total .tx.sum")].some((c) => c.textContent === "£1,600.50")`, "a figure again: the total is back");
    // The total's cells aren't typed in.
    await J.until(`document.querySelector(".doc-editor tr.total .tx.sum")?.isContentEditable === false`, "the added-up cell isn't editable");
    // Another writer changes a figure: added up again when read.
    const now = await md();
    await J.call(`/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: now.replace("| Fence | £80 |", "| Fence | £90 |") }, "PUT");
    await J.open(a.url, 1200);
    await J.until(`[...document.querySelectorAll(".doc-editor tr.total .tx.sum")].some((c) => c.textContent === "£1,610.50")`, "an agent's new figure is added up");


    // A picture picked by the arrows: Return describes it; once saved, the picture is picked again, so what is typed
    // next goes on a line under it (not onto the end of the line above). ⌘↓ from it goes to the doc's end.
    await J.call(`/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: "Top.\n\n![one](assets/none-1.png)\n\nCap one.\n\n![two](assets/none-2.png)\n\nCap two.\n\nLast.\n" }, "PUT");
    await J.open(a.url, 1200);
    await J.click(blk(/^Cap two/), "the second caption", { at: { dx: -3, dy: 10 } });
    await J.key("ArrowUp");
    await J.until(`/none-2/.test(document.querySelector(".doc-editor .blk.picked")?.innerHTML || "")`, "the second picture is picked");
    await J.key("Enter");
    await J.until(`document.activeElement?.getAttribute("aria-label") === "Description"`, "Return opens its description");
    await J.type("A wooden shed");
    await J.key("Enter");
    await J.type("Under it");
    await J.server(md, (m) => /!\[A wooden shed\]\(assets\/none-2\.png\)\n\nUnder it\n\nCap two\./.test(m) && m.includes("\nCap one.\n"), "after saving, what is typed goes on a line under the picture");
    await J.key("ArrowUp");
    await J.key("meta+ArrowDown");
    await J.type("!");
    await J.server(md, (m) => m.endsWith("Last.!\n"), "⌘↓ from a picked picture goes to the doc's end");
  });
});
