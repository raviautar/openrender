// A design, the way through it as a person goes: type in an artboard's heading, delete, undo and redo, paste a
// picture from outside, duplicate an artboard and take it back with Undo, comment on an artboard, reply and resolve
// with its Undo, rename, every export opened again, every row of the title menu once, duplicate, Delete and back from
// the Trash. Real mouse, keys, clipboard and downloads (test/journey-kit.mjs); each step checked on the page and on the
// server. Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";
import { writePng } from "../lib/png.mjs";

const HTML = `<!doctype html><html><head><meta charset="utf-8"><script src="./support.js"></script></head><body style="margin:0;font-family:sans-serif"><h1 style="margin:40px 40px 10px;font-size:40px;line-height:48px">Fresh bread</h1><p style="margin:0 40px">Baked at dawn.</p><button style="margin:20px 40px;width:160px;height:44px">Order</button></body></html>`;

test("a design, the whole way through as a person goes", { skip, timeout: 180000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "design", title: "Journey design" });
    await J.call(`/api/artifacts/${a.id}/canvas/ops`, { ops: [{ op: "board.add", file: "home.dc.html", entry: { x: 0, y: 0, w: 600, h: 400, title: "Home" }, html: HTML }] });
    const canvas = async () => (await J.call(`/api/artifacts/${a.id}/canvas`)).canvas;
    const boardText = async (file = "home.dc.html") => (await fetch(`${J.s.url}/a/${a.id}/files/project/${file}`).then((r) => r.text())).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    // a spot on the artboard, in its own pixels (it is a frame of its own, drawn at the canvas's zoom)
    const onBoard = async (x, y) => J.run(`(() => { const r = document.querySelector('.board[data-file="home.dc.html"]').getBoundingClientRect(); return [r.left + r.width * ${x} / 600, r.top + r.height * ${y} / 400]; })()`);
    await J.open(a.url);
    await J.until(`!!document.querySelector('.board[data-file="home.dc.html"] iframe')`, "the artboard is on the canvas");
    await J.run(`window.openRender.centerOn(300, 200, 1), 1`);
    await J.wait(800);

    // a double click on the heading picks its words whole, ready to type over (End and the arrows don't free them:
    // on main too, and an arrow then types into the next paragraph): the heading typed anew
    J.mark("type over the heading");
    await J.clickAt(await onBoard(200, 64), { count: 2 });
    await J.wait(500);
    await J.type("Fresh bread today", { delay: 90 });     // at a person's pace: faster, the second letter is lost (on main too)
    await J.wait(1000);
    await J.key("Escape");
    await J.server(() => boardText(), (t) => t.includes("Fresh bread today Baked"), "the heading typed over is kept");

    // shorter again, then undo and redo
    J.mark("delete, undo, redo");
    await J.clickAt(await onBoard(200, 64), { count: 2 });
    await J.wait(500);
    await J.type("Fresh bread", { delay: 90 });
    await J.wait(1000);
    await J.key("Escape"); await J.key("Escape");
    await J.server(() => boardText(), (t) => t.includes("Fresh bread Baked"), "the shorter heading is kept");
    await J.key("meta+z");
    await J.server(() => boardText(), (t) => t.includes("Fresh bread today"), "Undo brings the longer one back");
    await J.key("meta+shift+z");
    await J.server(() => boardText(), (t) => t.includes("Fresh bread Baked"), "Redo the shorter one");
    await J.key("meta+z");
    await J.server(() => boardText(), (t) => t.includes("Fresh bread today"), "and Undo once more");

    // a picture pasted from outside: it lies on the canvas
    J.mark("paste a picture");
    await J.clickAt(await onBoard(-200, 200));
    await J.clipboard({ png: writePng(Buffer.alloc(60 * 40 * 4, 200), 60, 40) });
    await J.paste();
    await J.server(async () => Object.keys((await canvas()).notes || {}).length, (n) => n === 1, "a picture pasted on the canvas comes in");
    await J.key("meta+z");
    await J.server(async () => Object.keys((await canvas()).notes || {}).length, (n) => n === 0, "Undo takes the picture back");

    // the artboard duplicated with Cmd+D (picked by its name), and Undo
    J.mark("duplicate an artboard");
    await J.click(`document.querySelector('.board-label[data-file="home.dc.html"]')`, "the artboard's name");
    await J.key("meta+d");
    await J.server(async () => Object.keys((await canvas()).boards).length, (n) => n === 2, "Cmd+D duplicates the artboard");
    await J.key("meta+z");
    await J.server(async () => Object.keys((await canvas()).boards).length, (n) => n === 1, "Undo takes the copy back");
    await J.key("Escape");

    // comment on the artboard's button, reply, resolve and its Undo
    J.mark("comment");
    await J.run(`window.openRender.centerOn(300, 200, 1), 1`);        // the artboard in the middle again (the copy moved the view)
    await J.wait(500);
    const t = await J.commentFlow(a.id, async () => {
      await J.click(`document.querySelector("#comments-btn")`, "the comment button");
      await J.wait(300);
      await J.clickAt(await onBoard(120, 200));
    }, { text: "Should this say Order now?", reply: "Yes, change it." });
    assert.equal(t.anchor?.board, "home.dc.html", "the comment is on the artboard");
    await J.key("Escape"); await J.key("Escape");

    J.mark("rename");
    await J.rename(a.id, "Journey design renamed");

    J.mark("exports");
    const rows = await J.menuRows();
    const got = await J.exportsAll(rows, async (f) => {
      if (/\.zip$/i.test(f.name) && !/png/i.test(f.name)) {
        const back = await J.reimport(f.name, f.bytes, `Back from ${f.name}`);
        if (back.status < 300 && back.body?.type === "design") {
          const files = await (await fetch(`${J.s.url}/api/artifacts/${back.body.id}/files`)).json();
          const html = files.find((x) => /\.dc\.html$/.test(x.path));
          assert.ok(html, `${f.name} brought back has the artboard`);
          assert.match(await fetch(`${J.s.url}/a/${back.body.id}/files/${html.path}`).then((r) => r.text()), /Fresh bread today/, `${f.name} brought back has the words`);
        }
      }
      if (/\.html?$/i.test(f.name)) assert.match(f.bytes.toString("utf8"), /Fresh bread today/, `${f.name} has the words`);
    });
    assert.ok(got.length >= 3, `the design exports in several formats (${got.join(", ")})`);

    J.mark("menu rows");
    await J.menuPass(rows, a.url);
    assert.ok((await boardText()).includes("Fresh bread today"), "after every menu row the design still holds its words");

    J.mark("duplicate, trash");
    const copy = await J.duplicate(a.id);
    assert.equal(Object.keys((await J.call(`/api/artifacts/${copy.id}/canvas`)).canvas.boards).length, 1, "the copy holds the artboard");
    await J.open(a.url);
    await J.trashAndBack(a.id, a.url);
    assert.ok((await boardText()).includes("Fresh bread today"), "back from the Trash with its words");
  });
});
