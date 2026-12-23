// An empty design offers four first artboards (viewer/design.js updateEmpty, edit.js firstBoard): a click makes one
// and the next keys go into its heading. A design comment outlines and names the element it is on (viewer/comments.js
// hoverElement, elementOf): with the pointer over a button in comment mode, the button's box and "Home · Button "Go"",
// not the whole artboard; the new comment's box says the same. Needs Chrome (skipped without it),
// OPENRENDER_TEST_BROWSER=0 skips it too.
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

test("an empty design's first artboard, typing in its heading at once; a comment outlines and names its element", { skip, timeout: 180000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-design-start-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body, method = body ? "POST" : "GET") => (await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const until = async (expr, what) => { for (let i = 0; i < 100; i++) { if (await run(expr)) return; await wait(50); } assert.fail(what); };
    const mouse = (type, x, y, buttons = 1) => b.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons: type === "mouseReleased" ? 0 : buttons, clickCount: 1 }, S);
    const key = async (k, code, vk) => { for (const type of ["keyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, ...(type === "keyDown" && k.length === 1 ? { text: k } : {}) }, S); };
    const rect = (sel) => run(`(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r && r.width ? { l: r.left, t: r.top, w: r.width, h: r.height } : null; })()`);

    // ---------- an empty design: Desktop, Phone, Square, A4
    const empty = await call("/api/artifacts", { type: "design", title: "Starting" });
    await b.load(S, `${s.url}${empty.url}`, { settle: 900 });
    assert.deepEqual(await run(`[...document.querySelectorAll("#empty .first-boards .fb-name")].map((e) => e.textContent)`), ["Desktop", "Phone", "Square", "A4"]);
    const phone = await rect('#empty .first-boards button[data-i="1"]');
    await mouse("mouseMoved", phone.l + phone.w / 2, phone.t + phone.h / 2, 0);
    await mouse("mousePressed", phone.l + phone.w / 2, phone.t + phone.h / 2);
    await mouse("mouseReleased", phone.l + phone.w / 2, phone.t + phone.h / 2);
    await until(`!!document.querySelector("[data-oa-editing]") || document.querySelector(".board.inspect-editing")`, "the heading opens for typing at once");
    await b.send("Input.insertText", { text: "Bake sale" }, S);
    await key("Escape", "Escape", 27);
    let file = null, html = "";
    for (let i = 0; i < 60; i++) {
      const c = (await call(`/api/artifacts/${empty.id}/canvas`)).canvas;
      file = Object.keys(c.boards)[0];
      if (file) html = await (await fetch(`${s.url}/a/${empty.id}/files/project/${file}`)).text();
      if (/<h1[^>]*>Bake sale<\/h1>/.test(html)) break;
      await wait(100);
    }
    const c = (await call(`/api/artifacts/${empty.id}/canvas`)).canvas;
    assert.deepEqual([c.boards[file].w, c.boards[file].h, c.boards[file].title], [390, 844, "Phone"], "a phone-sized artboard named Phone");
    assert.match(html, /<h1[^>]*>Bake sale<\/h1>/, "what was typed is its heading");

    // ---------- a comment on a button: the button outlined and named, not the whole artboard
    const design = await call("/api/artifacts", { type: "design", title: "Commenting" });
    const page = `<!doctype html><html><head><meta charset="utf-8"><script src="./support.js"></script></head><body style="margin:0"><main style="padding:40px"><button style="width:120px;height:40px;border:0;background:#333;color:#fff">Go</button></main></body></html>`;
    await call(`/api/artifacts/${design.id}/canvas/ops`, { ops: [{ op: "board.add", file: "home.dc.html", entry: { x: 0, y: 0, w: 600, h: 400, title: "Home" }, html: page }] });
    await b.load(S, `${s.url}${design.url}`, { settle: 900 });
    await run(`localStorage.setItem("oa-asked-agent:${design.id}", "1")`);
    await run(`window.openRender.centerOn(300, 200, 1)`);
    await wait(400);
    await until(`!!document.querySelector('.board[data-file="home.dc.html"] iframe')`, "the board is live");
    await wait(500);
    const board = await rect('.board[data-file="home.dc.html"]');
    await key("c", "KeyC", 67);
    await wait(300);
    const [x, y] = [board.l + 100, board.t + 60];
    await mouse("mouseMoved", x - 3, y, 0);
    await mouse("mouseMoved", x, y, 0);
    await until(`document.querySelector(".c-hover .c-el-name")?.textContent === 'Home · Button "Go"'`, "over the button: it is named");
    const hover = await rect(".c-hover");
    assert.ok(Math.abs(hover.l - (board.l + 40)) < 2 && Math.abs(hover.w - 120) < 2 && Math.abs(hover.h - 40) < 2, `the button's box is outlined, not the artboard's (${JSON.stringify(hover)})`);
    await mouse("mousePressed", x, y);
    await mouse("mouseReleased", x, y);
    await until(`!!document.querySelector(".c-composer textarea")`, "a new comment's box opens");
    await until(`document.querySelector(".c-composer .c-where")?.textContent === 'Home · Button "Go"'`, "its box says what it is on");
    await until(`document.querySelector(".c-area.on-el .c-el-name")?.textContent === 'Home · Button "Go"'`, "and the button stays outlined while it is written");
    const on = await rect(".c-area.on-el");
    assert.ok(Math.abs(on.w - 120) < 2 && Math.abs(on.h - 40) < 2, `the outline is the button's (${JSON.stringify(on)})`);
  } finally { b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
