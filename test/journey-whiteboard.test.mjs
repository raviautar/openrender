// A whiteboard, the way through it as a person goes: type on a sticky, delete one, undo and redo, paste words from
// outside, duplicate a sticky and take it back with Undo, comment on a sticky, reply and resolve with its Undo,
// rename, every export, every row of the title menu once, duplicate, Delete and back from the Trash. Real mouse, keys,
// clipboard and downloads (test/journey-kit.mjs); each step checked on the page and on the server. Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";
import { writePng } from "../lib/png.mjs";

test("a whiteboard, the whole way through as a person goes", { skip, timeout: 180000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "whiteboard", title: "Journey board" });
    await J.call(`/api/artifacts/${a.id}/board/ops`, { ops: [
      { op: "item.add", id: "s1", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "Rye loaf", fill: "yellow" } },
      { op: "item.add", id: "s2", item: { kind: "sticky", x: 220, y: 0, w: 180, h: 180, text: "Spelt", fill: "pink" } },
    ] });
    const board = async () => (await J.call(`/api/artifacts/${a.id}/board`)).board;
    const count = async () => Object.keys((await board()).items).length;
    // a spot on the board, in the board's own units, where it is on the screen now
    const at = async (x, y) => J.run(`(() => { const v = window.openRender.view, r = document.querySelector("#stage").getBoundingClientRect(); return [r.left + v.tx + ${x} * v.z, r.top + v.ty + ${y} * v.z]; })()`);
    await J.open(a.url);
    await J.until(`document.querySelectorAll(".wb-sticky").length === 2`, "both stickies are on the board");
    await J.run(`window.openRender.centerOn(200, 90, 1), 1`);
    await J.wait(400);

    // type on a sticky
    J.mark("type on a sticky");
    await J.clickAt(await at(90, 60), { count: 2 });
    await J.wait(300);
    await J.key("meta+ArrowDown");
    await J.key("End");
    await J.type(" today", { delay: 40 });
    await J.key("Escape");
    await J.server(async () => (await board()).items.s1?.text, (t) => t === "Rye loaf today", "words typed on the sticky are kept");

    // delete a sticky, undo, redo
    J.mark("delete, undo, redo");
    await J.clickAt(await at(310, 120));
    await J.key("Delete");
    await J.server(async () => !!(await board()).items.s2, (v) => v === false, "Delete takes the sticky off");
    await J.key("meta+z");
    await J.server(async () => (await board()).items.s2?.text, (t) => t === "Spelt", "Undo brings it back");
    await J.key("meta+shift+z");
    await J.server(async () => !!(await board()).items.s2, (v) => v === false, "Redo takes it off again");
    await J.key("meta+z");
    await J.server(async () => (await board()).items.s2?.text, (t) => t === "Spelt", "and Undo once more");

    // a picture pasted from outside onto an empty spot, then words
    J.mark("paste a picture");
    await J.clickAt(await at(100, 400));
    await J.key("Escape");
    await J.clipboard({ png: writePng(Buffer.alloc(60 * 40 * 4, 200), 60, 40) });
    await J.paste();
    await J.server(count, (n) => n === 3, "a picture pasted on the board comes in");
    await J.key("Escape");
    await J.key("meta+z");
    await J.server(count, (n) => n === 2, "Undo takes them back");
    await J.clipboard({ text: "Bake at dawn" });
    await J.paste();
    await J.server(board, (b) => Object.values(b.items).some((it) => it.kind === "text" && it.text === "Bake at dawn"), "pasted words come in as a text");
    await J.key("Escape");
    await J.key("meta+z");
    await J.server(count, (n) => n === 2, "Undo takes it back");

    // a sticky duplicated with Cmd+D, and Undo
    J.mark("duplicate a sticky");
    await J.clickAt(await at(90, 150));
    await J.key("meta+d");
    await J.server(count, (n) => n === 3, "Cmd+D duplicates the sticky");
    await J.key("meta+z");
    await J.server(count, (n) => n === 2, "Undo takes the copy back");
    await J.key("Escape");

    J.mark("comment");
    await J.run(`window.openRender.centerOn(200, 90, 1), 1`);
    await J.wait(300);
    const t = await J.commentFlow(a.id, async () => {
      await J.click(`document.querySelector("#comments-btn")`, "the comment button");
      await J.wait(300);
      await J.clickAt(await at(90, 140));
    }, { text: "Rye or wholemeal?", reply: "Rye." });
    assert.ok(t.anchor, `the comment has a place (${JSON.stringify(t.anchor)})`);
    await J.key("Escape"); await J.key("Escape");

    J.mark("rename");
    await J.rename(a.id, "Journey board renamed");

    J.mark("exports");
    const rows = await J.menuRows();
    const got = await J.exportsAll(rows, async () => {});
    assert.ok(got.length >= 1, `the board exports (${got.join(", ")})`);

    J.mark("menu rows");
    await J.menuPass(rows, a.url);
    assert.equal((await board()).items.s1.text, "Rye loaf today", "after every menu row the board still holds its stickies");

    J.mark("duplicate, trash");
    const copy = await J.duplicate(a.id);
    assert.equal(Object.keys((await J.call(`/api/artifacts/${copy.id}/board`)).board.items).length, 2, "the copy holds the stickies");
    await J.open(a.url);
    await J.trashAndBack(a.id, a.url);
    assert.equal((await board()).items.s1.text, "Rye loaf today", "back from the Trash with its stickies");
  });
});
