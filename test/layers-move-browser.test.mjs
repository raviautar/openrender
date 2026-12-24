// Several layers picked with a box drawn over a board (viewer/inspect.js pickIn) move together with one drag
// (inspect-more.js startDragMany), one Undo: placed freely, each moves by the same amount; side by side in a row, they go
// together, in their order, to where the line shows. Needs Chrome (skipped without it), OPENRENDER_TEST_BROWSER=0 skips it.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;

test("several picked layers move together, with one Undo", { skip, timeout: 180000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-layers-move-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const until = async (expr, what, n = 80) => { for (let i = 0; i < n; i++) { if (await run(expr)) return; await wait(50); } assert.fail(what); };
    const mouse = (type, x, y, buttons = 1) => b.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons: type === "mouseReleased" ? 0 : buttons, clickCount: 1 }, S);
    const drag = async ([x, y], [dx, dy]) => {
      await mouse("mouseMoved", x, y, 0);
      await mouse("mousePressed", x, y);
      for (let k = 1; k <= 8; k++) { await mouse("mouseMoved", x + (dx * k) / 8, y + (dy * k) / 8); await wait(40); }
      await wait(150);
      await mouse("mouseReleased", x + dx, y + dy);
      await wait(300);
    };
    const click = async ([x, y]) => { await mouse("mouseMoved", x, y, 0); await mouse("mousePressed", x, y); await mouse("mouseReleased", x, y); await wait(200); };
    const key = async (k, code, vk, mod = 0) => { for (const type of ["keyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, modifiers: mod }, S); };
    const undo = () => key("z", "KeyZ", 90, process.platform === "darwin" ? 4 : 2);
    const escape = async () => { await key("Escape", "Escape", 27); await wait(150); };
    const rect = (sel) => run(`(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r ? { l: r.left, t: r.top, w: r.width, h: r.height } : null; })()`);

    const design = await call("/api/artifacts", { type: "design", title: "Moving several layers" });
    const html = `<!doctype html><html><head><meta charset="utf-8"><script src="./support.js"></script></head><body style="margin:0;padding:330px 0 0 40px;position:relative;width:560px;height:70px">`
      + `<div style="position:absolute;left:40px;top:40px;width:60px;height:40px;background:#c33">A</div>`
      + `<div style="position:absolute;left:120px;top:40px;width:60px;height:40px;background:#3c3">B</div>`
      + `<nav style="position:absolute;left:40px;top:240px;display:flex;gap:20px"><span style="display:block;width:80px;height:40px;background:#33c;color:#fff">One</span><span style="display:block;width:80px;height:40px;background:#39c;color:#fff">Two</span><span style="display:block;width:80px;height:40px;background:#933;color:#fff">Three</span></nav>`
      + `<p style="margin:0;width:100px;height:30px">Note</p></body></html>`;
    await call(`/api/artifacts/${design.id}/canvas/ops`, { ops: [{ op: "board.add", file: "b.dc.html", entry: { x: 0, y: 0, w: 600, h: 400, title: "Home" }, html }] });
    // (as written: an undone style may come back with a space after each colon and semicolon)
    const fileText = async () => (await (await fetch(`${s.url}/a/${design.id}/files/project/b.dc.html`)).text()).replace(/([:;]) /g, "$1");
    await b.load(S, `${s.url}${design.url}`, { settle: 900 });
    await run(`window.openRender.centerOn(300, 200, 1)`);
    await wait(400);
    const r = await rect('.board[data-file="b.dc.html"]');
    const at = (x, y) => [r.l + x, r.t + y];
    await until(`!!document.querySelector('.board[data-file="b.dc.html"] iframe')`, "the board's frame is there");
    await wait(800);
    const original = await fileText();

    // ---------- two placed freely: a box over both, a drag on one moves both by the same amount, one Undo
    await drag(at(20, 20), [190, 80]);
    await until(`document.querySelectorAll(".in-box").length === 2`, "the box picks both");
    await drag(at(70, 60), [50, 30]);
    let text = "";
    for (let i = 0; i < 60 && !/left:\s*170px/.test(text = await fileText()); i++) await wait(100);
    const tag = (w) => new RegExp(`<div style="([^"]*)"[^>]*>${w}<`).exec(text)?.[1] || "";
    assert.ok(/left:\s*90px/.test(tag("A")) && /top:\s*70px/.test(tag("A")), "A moved by 50, 30: " + tag("A"));
    assert.ok(/left:\s*170px/.test(tag("B")) && /top:\s*70px/.test(tag("B")), "B moved by the same: " + tag("B"));
    assert.equal(await run(`document.querySelectorAll(".in-box").length`), 2, "both are still picked");
    await undo();
    for (let i = 0; i < 60 && (text = await fileText()) !== original; i++) await wait(100);
    assert.equal(text, original, "one Undo puts both back");
    await escape(); await escape();

    // ---------- two side by side in a row: a box over One and Two, dragged past Three, both go after it, in order
    await click([r.l - 60, r.t + 200]);
    await drag(at(30, 230), [200, 60]);
    await until(`document.querySelectorAll(".in-box").length === 2`, "the box picks One and Two");
    await drag(at(80, 260), [230, 0]);
    for (let i = 0; i < 60 && !/Three<\/span><span[^>]*>One/.test(text = await fileText()); i++) await wait(100);
    assert.match(text, /Three<\/span><span[^>]*>One<\/span><span[^>]*>Two/, "One and Two went after Three, in their order");
    await until(`document.querySelectorAll(".in-box").length === 2`, "both are still picked after the move");
    await undo();
    for (let i = 0; i < 60 && (text = await fileText()) !== original; i++) await wait(100);
    assert.equal(text, original, "one Undo puts the row back");
    await escape(); await escape();

    // ---------- one of each: it says they can't move together, and nothing moves
    await click([r.l - 60, r.t + 200]);
    await drag(at(20, 20), [200, 360]);
    await until(`document.querySelectorAll(".in-box").length >= 3`, "the box picks A and B, and some in the layout under them");
    await drag(at(70, 60), [40, 40]);
    await until(`[...document.querySelectorAll(".toast")].some((t) => /can't move together/.test(t.textContent))`, "it says they can't move together");
    await wait(400);
    assert.equal(await fileText(), original, "and nothing moved");
    await escape(); await escape();

    // ---------- a board deleted out of sight (the view moved away from it, still selected): it says so, with Undo
    await click([r.l - 60, r.t + 200]);
    await click(at(560, 380));
    assert.deepEqual(await run(`window.openRender.selection`), ["b:b.dc.html"], "the board is selected");
    await run(`window.openRender.centerOn(5000, 5000, 1)`);
    await wait(300);
    await key("Backspace", "Backspace", 8);
    const boards = async () => Object.keys((await call(`/api/artifacts/${design.id}/canvas`)).canvas.boards);
    for (let i = 0; i < 40 && (await boards()).length; i++) await wait(100);
    assert.deepEqual(await boards(), [], "Delete took it");
    const goneToast = `[...document.querySelectorAll(".toast")].find((t) => /Deleted “Home”, out of sight/.test(t.textContent))?.querySelector(".toast-action")`;
    await until(`!!${goneToast}`, "it says what went, out of sight, with Undo");
    await run(`${goneToast}.click()`);
    for (let i = 0; i < 40 && !(await boards()).length; i++) await wait(100);
    assert.deepEqual(await boards(), ["b.dc.html"], "its Undo brings it back");
  } finally { b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
