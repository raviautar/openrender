// A sheet, the way through it as a person goes: go to a cell by the name box, type numbers and a formula, delete,
// undo and redo, paste a table from Excel, plain tab-separated words, and a table copied from a doc, find, comment on
// a cell, reply and resolve with its Undo, rename, every export opened again, every row of the title menu once,
// duplicate, Delete and back from the Trash. Real mouse, keys, clipboard and downloads (test/journey-kit.mjs); each
// step checked on the page and on the server. Made-up numbers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip, looksLike } from "./journey-kit.mjs";

const EXCEL = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><body><!--StartFragment--><table><tr><td>Shop</td><td>Loaves</td></tr><tr><td>Mill Lane</td><td x:num>41</td></tr><tr><td>Harbour</td><td x:num>36</td></tr></table><!--EndFragment--></body></html>`;

test("a sheet, the whole way through as a person goes", { skip, timeout: 180000 }, async () => {
  await journey(async (J) => {
    const made = await J.reimport("bakes.csv", Buffer.from("Loaf,Count,Price\nRye,12,3.5\nSpelt,7,4\nWhite,20,2\n"), "Journey sheet");
    const a = { id: made.body.id, url: made.body.url || `/a/${made.body.id}` };
    const sid = Object.keys((await J.call(`/api/artifacts/${a.id}/sheet`)).sheets)[0];
    // the shown values, as words ("12", "" for an empty cell)
    const values = async (range) => ((await J.call(`/api/artifacts/${a.id}/sheet/values?sheet=${sid}&range=${range}`)).rows || []).map((r) => r.map((v) => (v == null ? "" : String(v))));
    const same = (v, want) => JSON.stringify(v) === JSON.stringify(want.map((r) => r.map(String)));
    const cell = async (ref) => (await values(`${ref}:${ref}`))?.[0]?.[0];
    const goTo = async (ref) => { await J.click(`document.querySelector(".sx-name")`, "the name box"); await J.key("meta+a"); await J.type(ref); await J.key("Enter"); await J.until(`document.querySelector(".sx-name").value === ${JSON.stringify(ref)}`, `the name box goes to ${ref}`); };
    await J.open(a.url);
    await J.until(`document.querySelector(".sx-input")?.value === "Loaf"`, "the sheet opens on A1");

    // type a formula and a row of numbers
    J.mark("type");
    await goTo("D2");
    await J.type("=B2*C2\n");
    await J.server(() => cell("D2"), (v) => v === "42", "a formula typed works out on the server");
    await goTo("A5");
    await J.type("Oat\t5\t3\n");
    await J.server(() => values("A5:C5"), (v) => same(v, [["Oat", 5, 3]]), "a typed row is kept, Tab moving along it");

    // delete, undo, redo
    J.mark("delete, undo, redo");
    await goTo("A5");
    await J.key("Delete");
    await J.server(() => cell("A5"), (v) => v === "", "Delete empties the cell");
    await J.key("meta+z");
    await J.server(() => cell("A5"), (v) => v === "Oat", "Undo brings it back");
    await J.key("meta+shift+z");
    await J.server(() => cell("A5"), (v) => v === "", "Redo empties it again");
    await J.key("meta+z");
    await J.server(() => cell("A5"), (v) => v === "Oat", "and Undo once more");

    // paste from outside: Excel, then plain tab-separated words
    J.mark("paste from outside");
    await goTo("F1");
    await J.clipboard({ html: EXCEL, text: "Shop\tLoaves\nMill Lane\t41\nHarbour\t36" });
    await J.paste();
    await J.server(() => values("F1:G3"), (v) => same(v, [["Shop", "Loaves"], ["Mill Lane", 41], ["Harbour", 36]]), "a table from Excel goes down as its cells");
    await goTo("F6");
    await J.clipboard({ text: "Week\t1\nWeek\t2" });
    await J.paste();
    await J.server(() => values("F6:G7"), (v) => same(v, [["Week", 1], ["Week", 2]]), "tab-separated words go down as cells");

    // a table copied in a doc, pasted here
    J.mark("paste a doc's table");
    const d = await J.call("/api/artifacts", { type: "doc", title: "Journey doc to copy" });
    const tab = (await J.call(`/api/artifacts/${d.id}/doc`)).tabs[0].id;
    await J.call(`/api/artifacts/${d.id}/doc/tabs/${tab}`, { markdown: "Before the table.\n\n| Cake | Slices |\n| --- | --- |\n| Lemon | 8 |\n| Carrot | 10 |\n\nAfter the table.\n" }, "PUT");
    await J.clipboard({ text: "" });
    await J.open(d.url);
    // the mouse dragged from the line over the table to the end of the line under it, as a person selects a table
    const from = await J.spot(`[...document.querySelectorAll(".doc-editor .blk")].find((b) => b.textContent.includes("Before the table"))`, { dx: 1, dy: 10 });
    const to = await J.spot(`[...document.querySelectorAll(".doc-editor .blk")].find((b) => b.textContent.includes("After the table"))`, { dx: -2, dy: 10 });
    await J.drag(from, to);
    await J.key("meta+c");
    await J.until(`navigator.clipboard.readText().then((t) => t.includes("Lemon"))`, "the doc's table is on the clipboard");
    await J.open(a.url);
    await goTo("I1");
    await J.paste();
    await J.server(() => values("I1:J3"), (v) => same(v, [["Cake", "Slices"], ["Lemon", 8], ["Carrot", 10]]), "a doc's table goes down as its cells");

    // find
    J.mark("find");
    await J.click(`document.querySelector(".sx-name")`, "back to the grid");
    await J.key("Escape");
    await J.key("meta+f");
    await J.until(`document.activeElement?.matches("input") && !document.activeElement.matches(".sx-name, .sx-input")`, "Cmd+F opens the find bar");
    await J.type("Spelt");
    await J.until(`/1 of 1|1\\/1/.test(document.activeElement.parentElement.closest("div").textContent + document.activeElement.closest("[class]").parentElement.textContent)`, "find says 1 of 1 for Spelt");
    await J.key("Escape");

    // comment on a cell, reply, resolve and its Undo
    J.mark("comment");
    await goTo("B3");
    await J.key("Escape");
    await J.key("meta+alt+m");
    await J.until(`document.activeElement?.matches("textarea") && !document.activeElement.matches(".sx-sink") && document.activeElement.getAttribute("aria-label") !== "Edit cell"`, "Cmd+Alt+M opens a comment box on the cell");
    await J.type("Is seven right?");
    await J.key("meta+Enter");
    const threads = async () => (await J.call(`/api/artifacts/${a.id}/comments`)).threads;
    const [t] = await J.server(threads, (l) => l.length === 1 && l[0].messages[0].text === "Is seven right?", "the comment is kept");
    assert.equal(t.anchor.cell, "B3", "on the cell it was made on");
    await J.wait(1000);
    await J.click(`[...document.querySelectorAll('textarea[placeholder="Reply"]')].find((x) => x.offsetParent)`, "the comment's card has a reply box");
    await J.type("Yes, seven.");
    await J.key("Enter");
    await J.server(threads, (l) => l[0].messages.length === 2 && l[0].messages[1].text === "Yes, seven.", "the reply is kept");
    await J.wait(600);
    await J.click(`[...document.querySelectorAll('button[aria-label="Resolve"]')].find((b) => b.offsetParent)`, "the card's Resolve");
    await J.server(threads, (l) => l[0].resolved === true, "Resolve is kept");
    await J.toastAction("/resolved/i", "the resolve says so with an Undo");
    await J.server(threads, (l) => l[0].resolved === false, "its Undo opens it again");

    J.mark("rename");
    await J.rename(a.id, "Journey sheet renamed");

    // every export, opened again
    J.mark("exports");
    const rows = await J.menuRows();
    // Export opens a dialog of formats: each row of it once
    await J.menu("Export");
    const formats = await J.until(`(() => { const l = [...document.querySelectorAll("dialog[open] .dx-row:not([disabled])")].map((b) => b.dataset.f); return l.length && l; })()`, "Export shows its formats");
    await J.closeMenus(); await J.key("Escape");
    assert.ok(formats.length >= 3, `the sheet exports in several formats (${formats.join(", ")})`);
    for (const fmt of formats) {
      const f = await J.download(async () => { await J.menu("Export"); await J.click(`document.querySelector('dialog[open] .dx-row[data-f="${fmt}"]')`, `Export's ${fmt} row`); }, `Export ${fmt}`);
      const p = ["Export", fmt];
      assert.ok(looksLike(f.name, f.bytes), `${p.at(-1)}: ${f.name} is a real file of its kind`);
      if (/\.(xlsx|csv)$/i.test(f.name)) {
        const back = await J.reimport(f.name, f.bytes, `Back from ${f.name}`);
        assert.ok(back.status < 300, `${f.name} comes back in (${JSON.stringify(back.body).slice(0, 120)})`);
        const bs = Object.keys((await J.call(`/api/artifacts/${back.body.id}/sheet`)).sheets)[0];
        const v = (await J.call(`/api/artifacts/${back.body.id}/sheet/values?sheet=${bs}&range=A1:D5`)).rows;
        assert.equal(v[2][0], "Spelt", `${f.name} brought back has the rows`);
        assert.equal(Number(v[1][3]), 42, `${f.name} brought back has the formula's value`);
      }
    }

    // every other row of the title menu once
    J.mark("menu rows");
    for (const [p, off] of rows) {
      if (off || (/^(Export|Download|Delete|Duplicate|Refresh|Rename)$/.test(p[0]) && !p.at(-1).endsWith("…")) || /^(Undo|Redo)$/.test(p.at(-1))) continue;
      J.mark(`  menu: ${p.join(" > ")}`);
      try { await J.menu(...p); } catch (e) { if (!/it is on the page/.test(e.message)) throw e; await J.closeMenus(); continue; }
      await J.wait(300);
      await J.closeMenus(); await J.key("Escape");
      if (!(await J.run(`location.pathname`)).endsWith(a.id) || !(await J.run(`!!document.querySelector("#more-btn")?.getClientRects().length`))) await J.open(a.url);
    }
    assert.equal(await cell("A5"), "Oat", "after every menu row the sheet still holds its cells");
    await J.run(`localStorage.clear(), sessionStorage.clear(), 1`);
    await J.open(a.url);

    // duplicate, then Delete and back from the Trash
    J.mark("duplicate, trash");
    const copy = await J.duplicate(a.id);
    const cs = Object.keys((await J.call(`/api/artifacts/${copy.id}/sheet`)).sheets)[0];
    assert.equal((await J.call(`/api/artifacts/${copy.id}/sheet/values?sheet=${cs}&range=A5:A5`)).rows[0][0], "Oat", "the copy holds the cells");
    await J.open(a.url);
    await J.trashAndBack(a.id, a.url);
    assert.equal(await cell("A5"), "Oat", "back from the Trash with its cells");
  });
});
