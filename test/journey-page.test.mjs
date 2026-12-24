// A web page (a code render), the way through it as a person goes: its code typed in, deleted, undone and redone,
// words pasted from outside, the preview showing them, comment on the preview, reply and resolve with its Undo,
// rename, every export, every row of the title menu once, duplicate, Delete and back from the Trash. Real mouse,
// keys, clipboard and downloads (test/journey-kit.mjs); each step checked on the page and on the server. Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

const PAGE = "<!doctype html>\n<html>\n<body>\n<h1>Fresh bread</h1>\n<p>Baked at dawn.</p>\n</body>\n</html>\n";

test("a web page, the whole way through as a person goes", { skip, timeout: 180000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "code", title: "Journey page", kind: "html" });
    await J.call(`/api/artifacts/${a.id}/code`, { text: PAGE, kind: "html" }, "PUT");
    const code = async () => (await J.call(`/api/artifacts/${a.id}/code`)).text;
    const line = (words) => `[...document.querySelectorAll(".cm-line")].find((l) => l.textContent.includes(${JSON.stringify(words)}))`;
    const shown = async () => (await J.frameTexts()).map((f) => f.text).join(" ");
    await J.open(a.url);
    await J.server(shown, (t) => t.includes("Fresh bread"), "the page runs and shows its words");
    await J.click(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Code")`, "the Code view");
    await J.until(`!!document.querySelector(".cm-content")`, "the code is shown");

    // type in the code
    J.mark("type in the code");
    await J.click(line("Fresh bread"), "the heading's line", { at: { dx: -4, dy: 8 } });
    await J.key("End");
    await J.key("ArrowLeft", { times: 5 });
    await J.type(" today");
    await J.server(code, (t) => t.includes("<h1>Fresh bread today</h1>"), "words typed in the code are kept");

    // delete, undo, redo
    J.mark("delete, undo, redo");
    await J.wait(800);
    await J.key("Backspace", { times: 6 });
    await J.server(code, (t) => t.includes("<h1>Fresh bread</h1>"), "Backspace takes letters off");
    await J.wait(800);
    await J.key("meta+z");
    await J.server(code, (t) => t.includes("<h1>Fresh bread today</h1>"), "Undo brings them back");
    await J.key("meta+shift+z");
    await J.server(code, (t) => t.includes("<h1>Fresh bread</h1>"), "Redo takes them off again");
    await J.key("meta+z");
    await J.server(code, (t) => t.includes("<h1>Fresh bread today</h1>"), "and Undo once more");

    // words pasted from outside, on a line of their own
    J.mark("paste");
    await J.click(line("Baked at dawn"), "the paragraph's line", { at: { dx: -4, dy: 8 } });
    await J.key("End");
    await J.key("Enter");
    await J.clipboard({ text: "<p>Open on Sundays.</p>" });
    await J.paste();
    await J.server(code, (t) => t.includes("<p>Open on Sundays.</p>"), "words pasted in the code are kept");

    // the preview shows the change
    J.mark("preview");
    await J.click(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Preview")`, "the Preview view");
    await J.server(shown, (t) => t.includes("Fresh bread today") && t.includes("Open on Sundays."), "the preview shows the new words");

    J.mark("comment");
    const t = await J.commentFlow(a.id, async () => {
      await J.click(`document.querySelector('button[aria-label="Comment"]')`, "the comment button");
      await J.wait(300);
      const f = await J.run(`(() => { const r = [...document.querySelectorAll("iframe")].find((x) => x.offsetParent).getBoundingClientRect(); return [r.left + 120, r.top + 40]; })()`);
      await J.clickAt(f);
    }, { text: "Should it say today?", reply: "Yes." });
    assert.ok(t.anchor, `the comment has a place (${JSON.stringify(t.anchor)})`);
    await J.key("Escape"); await J.key("Escape");

    J.mark("rename");
    await J.rename(a.id, "Journey page renamed");

    J.mark("exports");
    const rows = await J.menuRows();
    const got = await J.exportsAll(rows, async (f) => { if (/\.html?$/i.test(f.name)) assert.match(f.bytes.toString("utf8"), /Fresh bread today/, `${f.name} has the words`); });
    assert.ok(got.length >= 1, `the page exports (${got.join(", ")})`);

    J.mark("menu rows");
    await J.menuPass(rows, a.url);
    assert.ok((await code()).includes("Fresh bread today"), "after every menu row the page still holds its code");

    J.mark("duplicate, trash");
    const copy = await J.duplicate(a.id);
    assert.ok((await J.call(`/api/artifacts/${copy.id}/code`)).text.includes("Fresh bread today"), "the copy holds the code");
    await J.open(a.url);
    await J.trashAndBack(a.id, a.url);
    assert.ok((await code()).includes("Fresh bread today"), "back from the Trash with its code");
  });
});
