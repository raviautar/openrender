// A doc, the way through it as a person goes: type, delete, undo and redo, paste from outside (a table from Excel,
// plain words), find, comment, reply and resolve with its Undo, rename, version history, every export opened again,
// duplicate, Delete and back from the Trash, and every row of the title menu once. Real mouse, keys, clipboard and
// downloads (test/journey-kit.mjs); each step checked on the page and on the server. Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip, looksLike } from "./journey-kit.mjs";

const EXCEL = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><body><!--StartFragment--><table><tr><td>Loaf</td><td>Count</td></tr><tr><td>Rye</td><td x:num>12</td></tr><tr><td>Spelt</td><td x:num>7</td></tr></table><!--EndFragment--></body></html>`;

test("a doc, the whole way through as a person goes", { skip, timeout: 180000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "doc", title: "Journey doc" });
    const tab = (await J.call(`/api/artifacts/${a.id}/doc`)).tabs[0].id;
    await J.call(`/api/artifacts/${a.id}/doc/tabs/${tab}`, { markdown: "# Shop plan\n\nAlpha line about the bakery.\n\nBeta line about bread.\n" }, "PUT");
    const md = async () => (await J.call(`/api/artifacts/${a.id}/doc/tabs/${tab}`)).markdown;
    const block = (i) => `[...document.querySelectorAll(".doc-editor .blk")][${i}]`;
    await J.open(a.url);

    // type at the end of a line
    J.mark('type at the end of a line');
    await J.click(block(1), "the Alpha line", { at: { dx: -4, dy: 12 } });
    await J.key("End");
    await J.type(" Typed here.");
    await J.server(md, (m) => m.includes("about the bakery. Typed here."), "typed words are kept");
    // delete, undo, redo (typing is one Undo step per pause: a person stops a moment between typing and deleting)
    J.mark('delete, undo, redo (typing is one Undo s');
    await J.wait(1000);
    await J.key("Backspace", { times: 5 });
    await J.server(md, (m) => m.includes("bakery. Typed") && !m.includes("Typed here"), "Backspace takes letters off");
    await J.wait(1000);
    await J.key("meta+z");
    await J.server(md, (m) => m.includes("Typed here"), "Undo brings them back");
    await J.key("meta+shift+z");
    await J.server(md, (m) => !m.includes("Typed here"), "Redo takes them off again");
    await J.key("meta+z");
    await J.server(md, (m) => m.includes("Typed here."), "and Undo once more");

    // paste from outside: a table from Excel on a new line, then plain words
    J.mark('paste from outside: a table from Excel o');
    await J.click(block(2), "the Beta line", { at: { dx: -4, dy: 12 } });
    await J.key("End");
    await J.key("Enter");
    await J.clipboard({ html: EXCEL, text: "Loaf\tCount\nRye\t12\nSpelt\t7" });
    await J.paste();
    await J.server(md, (m) => /\|\s*Rye\s*\|\s*12\s*\|/.test(m) && /Spelt/.test(m), "a table pasted from Excel is a table");
    await J.click(block(1), "the Alpha line again", { at: { dx: -4, dy: 12 } });
    await J.key("End");
    await J.clipboard({ text: " Pasted words." });
    await J.paste();
    await J.server(md, (m) => m.includes("Typed here. Pasted words."), "plain words pasted go in where the cursor is, their space kept");

    // find
    J.mark('find');
    await J.key("meta+f");
    await J.until(`document.activeElement?.matches("input") && !!document.activeElement.closest(".find, .find-bar, [role=search], .doc-find")`, "Cmd+F opens the find bar");
    await J.type("bread");
    await J.until(`/1 of 1|1\\/1/.test(document.activeElement.closest(".find, .find-bar, [role=search], .doc-find").textContent)`, "find says 1 of 1 for bread");
    await J.key("Escape");

    // comment on a word, reply, resolve, and the resolve's Undo
    J.mark('comment on a word, reply, resolve, and t');
    await J.click(block(2), "the word Beta", { at: { dx: 16, dy: 12 }, count: 2 });
    await J.key("meta+alt+m");
    await J.until(`document.activeElement?.matches("textarea, [contenteditable=true]") && !document.activeElement.closest(".doc-editor")`, "Cmd+Alt+M opens a comment box");
    await J.type("Is this the right loaf?");
    await J.key("meta+Enter");
    const threads = async () => (await J.call(`/api/artifacts/${a.id}/comments`)).threads;
    const [t] = await J.server(threads, (l) => l.length === 1 && l[0].messages[0].text === "Is this the right loaf?", "the comment is kept");
    assert.match(JSON.stringify(t.anchor), /Beta/, "on the word it was made on");
    await J.wait(1000);         // a person reads the card a moment before replying
    await J.click(`document.querySelector('textarea[placeholder="Reply"]')`, "the comment's card has a reply box");
    await J.type("Yes, the rye.");
    await J.key("Enter");
    await J.server(threads, (l) => l[0].messages.length === 2 && l[0].messages[1].text === "Yes, the rye.", "the reply is kept");
    await J.wait(600);
    await J.click(`[...document.querySelectorAll('button[aria-label="Resolve"]')].find((b) => b.offsetParent)`, "the card's Resolve");
    await J.server(threads, (l) => l[0].resolved === true, "Resolve is kept");
    await J.toastAction("/resolved/i", "the resolve says so with an Undo");
    await J.server(threads, (l) => l[0].resolved === false, "its Undo opens it again");

    // rename, and version history opens with the versions in it
    J.mark('rename, and version history opens with t');
    await J.rename(a.id, "Journey doc renamed");
    await J.menu("Version history");
    await J.until(`document.querySelectorAll(".doc-panel.history .dp-list > *").length >= 1`, "version history lists the versions");
    await J.key("Escape");

    // every export, opened again
    J.mark('every export, opened again');
    const rows = await J.menuRows();
    const exports = rows.filter(([p, off]) => p[0] === "Export" && !off && !p.at(-1).endsWith("…")).map(([p]) => p);
    assert.ok(exports.length >= 4, `the doc exports in several formats (${exports.map((p) => p.at(-1)).join(", ")})`);
    for (const p of exports) {
      const f = await J.download(() => J.menu(...p), p.join(" > "));
      assert.ok(looksLike(f.name, f.bytes), `${p.at(-1)}: ${f.name} is a real file of its kind`);
      const text = f.bytes.toString("utf8");
      if (/\.(md|txt|html?)$/i.test(f.name)) assert.ok(text.includes("Alpha line about the bakery"), `${f.name} has the doc's words`);
      if (/\.(docx|md|txt)$/i.test(f.name)) {
        const back = await J.reimport(f.name, f.bytes, `Back from ${f.name}`);
        assert.equal(back.status < 300, true, `${f.name} comes back in (${JSON.stringify(back.body).slice(0, 120)})`);
        const d = await J.call(`/api/artifacts/${back.body.id}/doc`);
        const words = (await J.call(`/api/artifacts/${back.body.id}/doc/tabs/${d.tabs[0].id}`)).markdown;
        assert.ok(words.includes("Alpha line about the bakery") && words.includes("Rye"), `${f.name} brought back has the words and the table`);
      }
    }

    // every other row of the title menu once, each on its own: no error, and the page still holds the doc
    J.mark('every other row of the title menu once, ');
    const skipRows = /^(Export|Delete|Duplicate|Refresh|Rename)$/;
    for (const [p, off] of rows) {
      if (off || (skipRows.test(p[0]) && !p.at(-1).endsWith("…")) || /^(Undo|Redo)$/.test(p.at(-1))) continue;     // Undo and Redo: by key above
      J.mark(`  menu: ${p.join(" > ")}`);
      // a row an earlier row turned into another (Hide header, then Show header) is passed by
      try { await J.menu(...p); } catch (e) { if (!/it is on the page/.test(e.message)) throw e; await J.key("Escape"); await J.key("Escape"); continue; }
      await J.wait(300);
      await J.closeMenus(); await J.key("Escape");
      // a row that leaves the page or hides its bar (full screen, a new render): back to the doc as it was
      if (!(await J.run(`location.pathname`)).endsWith(a.id) || !(await J.run(`!!document.querySelector("#more-btn")?.getClientRects().length`))) await J.open(a.url);
    }
    assert.ok((await md()).includes("Pasted words."), "after every menu row the doc still holds its words");
    // what those rows set for this viewer (hidden comments, the bottom bar, the header) back as it was
    await J.run(`localStorage.clear(), sessionStorage.clear(), 1`);
    await J.open(a.url);

    // duplicate: the copy holds the words; then Delete and back from the Trash
    J.mark('duplicate: the copy holds the words; the');
    const copy = await J.duplicate(a.id);
    const cd = await J.call(`/api/artifacts/${copy.id}/doc`);
    assert.ok((await J.call(`/api/artifacts/${copy.id}/doc/tabs/${cd.tabs[0].id}`)).markdown.includes("Pasted words."), "the copy holds the words");
    await J.open(a.url);
    await J.trashAndBack(a.id, a.url);
    assert.ok((await md()).includes("Pasted words."), "back from the Trash with its words");
  });
});
