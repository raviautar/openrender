// A press-drag inside a board that isn't selected never moves it (viewer/edit.js boardPress): on a blank spot it draws
// a selection box, on a layer it picks that layer, a click selects the board, and once selected a drag anywhere inside
// moves it. Its name moves it at once. On a whiteboard a section's body is the same (wb-edit.js sectionPress), its
// title moves it at once, and a sticky still moves at once. Needs Chrome (skipped without it), OPENRENDER_TEST_BROWSER=0
// skips it too.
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

test("a press-drag inside a board or section that isn't selected never moves it", { skip, timeout: 180000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-board-press-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body, method = body ? "POST" : "GET") => (await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const until = async (expr, what) => { for (let i = 0; i < 80; i++) { if (await run(expr)) return; await wait(50); } assert.fail(what); };
    const mouse = (type, x, y, buttons = 1) => b.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons: type === "mouseReleased" ? 0 : buttons, clickCount: 1 }, S);
    const drag = async ([x, y], [dx, dy]) => {
      await mouse("mouseMoved", x, y, 0);
      await mouse("mousePressed", x, y);
      for (let k = 1; k <= 6; k++) { await mouse("mouseMoved", x + (dx * k) / 6, y + (dy * k) / 6); await wait(30); }
      await mouse("mouseReleased", x + dx, y + dy);
      await wait(250);
    };
    const click = async ([x, y]) => { await mouse("mouseMoved", x, y, 0); await mouse("mousePressed", x, y); await mouse("mouseReleased", x, y); await wait(200); };
    const escape = () => run(`document.querySelector("#stage").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
    const rect = (sel) => run(`(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r ? { l: r.left, t: r.top, w: r.width, h: r.height } : null; })()`);
    const selection = () => run(`window.openRender.selection`);
    const settle = async (get, was) => { let now = await get(); for (let i = 0; i < 30 && JSON.stringify(now) === JSON.stringify(was); i++) { await wait(50); now = await get(); } return now; };

    // ---------- a design: one board with a dark button near its top left, blank elsewhere
    const design = await call("/api/artifacts", { type: "design", title: "Pressing a board" });
    const html = `<!doctype html><html><head><meta charset="utf-8"><script src="./support.js"></script></head><body style="margin:0"><main style="padding:40px"><button style="width:120px;height:40px;border:0;background:#333;color:#fff">Go</button> <button style="width:120px;height:40px;border:0;background:#555;color:#fff">Stop</button></main><p style="position:absolute;left:420px;top:340px;margin:0">Far</p></body></html>`;
    await call(`/api/artifacts/${design.id}/canvas/ops`, { ops: [{ op: "board.add", file: "b.dc.html", entry: { x: 0, y: 0, w: 600, h: 400, title: "Home" }, html }] });
    const boardAt = async () => { const c = (await call(`/api/artifacts/${design.id}/canvas`)).canvas.boards["b.dc.html"]; return [c.x, c.y]; };
    await b.load(S, `${s.url}${design.url}`, { settle: 900 });
    await run(`window.openRender.centerOn(300, 200, 1)`);
    await wait(400);
    let r = await rect('.board[data-file="b.dc.html"]');
    assert.ok(r, "the board is on the page");
    const at = (x, y) => [r.l + x, r.t + y];
    const home = await boardAt();

    // blank spot: a box, the board stays and isn't picked (the box doesn't cover it)
    await drag(at(400, 300), [60, 40]);
    assert.deepEqual(await boardAt(), home, "a drag on a blank spot leaves the board where it is");
    assert.deepEqual(await selection(), [], "and the box over part of it picks nothing");
    // the first time in this browser, one line by the pointer says what moves it
    await until(`document.querySelector(".name-hint")?.textContent === "Drag its name to move this artboard"`, "the first empty drag says the name moves it");
    assert.notEqual(await run(`getComputedStyle(document.querySelector('.board-label[data-file="b.dc.html"]'), "::before").content`), "none", "a grip by the name, before any hover");

    // a layer: picks that layer, the board stays
    await until(`!!document.querySelector('.board[data-file="b.dc.html"] iframe')`, "the board's frame is there");
    await wait(600);
    await drag(at(100, 60), [50, 30]);
    assert.deepEqual(await boardAt(), home, "a drag on a layer leaves the board where it is");
    await until(`!!document.querySelector(".in-box")`, "a drag on a layer picks that layer");
    await escape(); await wait(150); await escape(); await wait(150);

    // a box from a blank spot (the page's padding) over both buttons: both are picked, not the words far off;
    // Delete takes both as one step and one Undo brings them back
    await click([r.l - 60, r.t + 200]);
    assert.deepEqual(await selection(), [], "a click on the canvas beside it selects nothing");
    const fileText = async () => (await fetch(`${s.url}/a/${design.id}/files/project/b.dc.html`)).text();
    await drag(at(28, 28), [272, 70]);
    assert.deepEqual(await boardAt(), home, "a box inside it leaves the board where it is");
    await until(`document.querySelectorAll(".in-box").length === 2`, "the box picks the two buttons wholly inside it");
    for (const type of ["keyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 }, S);
    let text = "";
    for (let i = 0; i < 60 && /<button/.test(text = await fileText()); i++) await wait(100);
    assert.ok(!/<button/.test(text) && /Far/.test(text), "Delete takes both buttons, the words far off stay");
    for (const type of ["keyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: process.platform === "darwin" ? 4 : 2 }, S);
    for (let i = 0; i < 60 && (text = await fileText()).split("<button").length !== 3; i++) await wait(100);
    assert.equal(text.split("<button").length, 3, "one Undo brings both back");
    await escape(); await wait(150); await escape(); await wait(150);

    // a click selects it, and then a drag anywhere inside moves it; one Undo puts it back
    await click(at(400, 300));
    assert.deepEqual(await selection(), ["b:b.dc.html"], "a click inside selects the board");
    await drag(at(400, 300), [40, 30]);
    const moved = await settle(boardAt, home);
    assert.notDeepEqual(moved, home, "once selected, a drag inside moves it");
    for (const type of ["keyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: process.platform === "darwin" ? 4 : 2 }, S);
    assert.deepEqual(await settle(boardAt, moved), home, "one Undo puts it back");

    // the line went by itself, and an empty drag doesn't bring it back in this browser
    await until(`!document.querySelector(".name-hint")`, "the line goes after a few seconds");
    await escape(); await wait(150);
    await drag(at(400, 300), [60, 40]);
    await wait(800);
    assert.equal(await run(`document.querySelectorAll(".name-hint").length`), 0, "once per browser");

    // its name moves it at once, from nothing selected
    await escape(); await wait(150);
    r = await rect('.board[data-file="b.dc.html"]');
    const name = await rect('.board-label[data-file="b.dc.html"] .name');
    assert.ok(name, "the board's name is there");
    assert.equal(await run(`getComputedStyle(document.querySelector('.board-label[data-file="b.dc.html"] .name')).cursor`), "move", "the name says it moves the board");
    await drag([name.l + 8, name.t + name.h / 2], [40, 30]);
    assert.notDeepEqual(await settle(boardAt, home), home, "a drag on its name moves it at once");

    // a quick drag let go before the board says what is under the pointer (a board without the shim never says): it is
    // still a box, so it says what moves the board instead of nothing happening at all
    await call(`/api/artifacts/${design.id}/canvas/ops`, { ops: [{ op: "board.add", file: "q.dc.html", entry: { x: 900, y: 0, w: 400, h: 400, title: "Quick" }, html: "<!doctype html><html><body style='margin:0'><p>Plain</p></body></html>" }] });
    await b.load(S, `${s.url}${design.url}`, { settle: 900 });
    await run(`window.openRender.centerOn(1100, 200, 1)`);
    await wait(400);
    await run(`localStorage.removeItem("oa-name-moves")`);
    const q = await rect('.board[data-file="q.dc.html"]');
    await mouse("mouseMoved", q.l + 200, q.t + 300, 0);
    await mouse("mousePressed", q.l + 200, q.t + 300);
    for (let k = 1; k <= 3; k++) await mouse("mouseMoved", q.l + 200 + k * 10, q.t + 300 + k * 6);
    await mouse("mouseReleased", q.l + 230, q.t + 318);
    await until(`document.querySelector(".name-hint")?.textContent === "Drag its name to move this artboard"`, "a quick drag says it too");

    // ---------- a whiteboard: a section with a sticky in it
    const wb = await call("/api/artifacts", { type: "whiteboard", title: "Pressing a section" });
    await call(`/api/artifacts/${wb.id}/board/ops`, { ops: [
      { op: "item.add", id: "s", item: { kind: "section", x: 0, y: 0, w: 600, h: 300, title: "Now" } },
      { op: "item.add", id: "n", item: { kind: "sticky", x: 380, y: 80, w: 160, h: 160, text: "Hot showers", fill: "yellow" } },
    ] });
    const itemAt = async (id) => { const it = (await call(`/api/artifacts/${wb.id}/board`)).board.items[id]; return [it.x, it.y]; };
    await b.load(S, `${s.url}${wb.url}`, { settle: 900 });
    await run(`window.openRender.centerOn(300, 150, 1)`);
    await wait(400);
    const sec = await rect(".wb-section");
    const inSec = (x, y) => [sec.l + x, sec.t + y];
    const secHome = await itemAt("s");

    await run(`localStorage.removeItem("oa-name-moves")`);      // (as a browser that never saw the line)
    await drag(inSec(60, 240), [80, 40]);
    assert.deepEqual(await itemAt("s"), secHome, "a drag on a section's body that isn't selected leaves it where it is");
    assert.ok(!(await selection()).includes("s"), "and the box over part of it doesn't pick it");
    await until(`document.querySelector(".name-hint")?.textContent === "Drag its title to move this section"`, "the first empty drag in a section says its title moves it");
    assert.match(await run(`getComputedStyle(document.querySelector(".wb-sec-title")).backgroundImage`), /svg/, "a grip before the title");
    // its title moves it, and the line goes at once
    const t0 = await rect(".wb-section .wb-sec-title");
    await drag([t0.l + 20, t0.t + t0.h / 2], [10, 0]);
    const secHome2 = await settle(() => itemAt("s"), secHome);
    assert.notDeepEqual(secHome2, secHome, "its title moves it");
    assert.equal(await run(`document.querySelectorAll(".name-hint").length`), 0, "the line goes at the first move");
    for (const type of ["keyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: process.platform === "darwin" ? 4 : 2 }, S);
    assert.deepEqual(await settle(() => itemAt("s"), secHome2), secHome, "one Undo puts it back");
    await escape(); await wait(150);

    await click(inSec(60, 240));
    assert.deepEqual(await selection(), ["s"], "a click on its body selects it");
    await drag(inSec(60, 240), [30, 20]);
    const secMoved = await settle(() => itemAt("s"), secHome);
    assert.notDeepEqual(secMoved, secHome, "once selected, a drag on its body moves it");

    await escape(); await wait(150);
    const title = await rect(".wb-section .wb-sec-title");
    await drag([title.l + 6, title.t + title.h / 2], [30, 20]);
    assert.notDeepEqual(await settle(() => itemAt("s"), secMoved), secMoved, "a drag on its title moves it at once");

    await escape(); await wait(150);
    const stickyHome = await itemAt("n");
    const st = await rect(".wb-item.wb-sticky") || await rect('[data-id="n"]');
    assert.ok(st, "the sticky is on the page");
    await drag([st.l + st.w / 2, st.t + st.h / 2], [30, 20]);
    assert.notDeepEqual(await settle(() => itemAt("n"), stickyHome), stickyHome, "a sticky still moves at once");
  } finally { b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
