// A double-click on a design's heading opens its words with the word under the pointer picked, as anywhere else; End,
// Home and the arrows put the caret in the heading, and typing never leaves it for the next paragraph. Keys typed at
// machine speed while the words open are all kept (viewer/edit.js, inspect.js editAt, dc-shim.js edit and typeKeys).
// Needs Chrome (skipped without it), OPENRENDER_TEST_BROWSER=0 skips it too.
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
const CODES = { End: 35, Home: 36, ArrowRight: 39, ArrowLeft: 37, Escape: 27 };

test("a double-click on a heading picks the word; End and the arrows stay in it; keys at machine speed are kept", { skip, timeout: 180000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-heading-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  const html = `<!doctype html><html><head><script src="./support.js"></script></head><body style="margin:0;font:16px sans-serif"><main style="padding:40px"><h1 style="margin:0 0 12px;font-size:40px">Fresh bread</h1><p>Baked every morning.</p></main></body></html>`;
  try {
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (e) => (await b.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const key = async (k) => {
      if (CODES[k]) { for (const type of ["rawKeyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: CODES[k] }, S); return; }
      if (k === "SelectAll") { for (const type of ["rawKeyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 4, ...(type === "rawKeyDown" ? { commands: ["selectAll"] } : {}) }, S); return; }
      const code = `Key${k.toUpperCase()}`, vk = k.toUpperCase().charCodeAt(0);
      await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, text: k, windowsVirtualKeyCode: vk }, S);
      await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk }, S);
    };
    const cases = [
      ["typed at once", "XY", 0, "XY bread"],
      ["typed 90 ms apart", "XY", 90, "XY bread"],
      ["End, then typed", ["End", ..."XY"], 0, "Fresh breadXY"],
      ["Right, then typed", ["ArrowRight", ..."XY"], 0, "FreshXY bread"],
      ["Left, then typed", ["ArrowLeft", ..."XY"], 0, "XYFresh bread"],
      ["Home, then typed", ["Home", ..."XY"], 0, "XYFresh bread"],
      ["End a moment later, then typed", ["End", ..."XY"], -1, "Fresh breadXY"],
      ["⌘A, then typed", ["SelectAll", ..."XY"], 0, "XY"],
      ["⌘A a moment later, then typed", ["SelectAll", ..."XY"], -1, "XY"],
      // a heading with an emphasised word: its plain words open too, the mark stays on its word
      ["with a mark, typed at once", "XY", 0, "XY <em>bread</em> today", true],
      ["with a mark, End, then typed", ["End", ..."XY"], 0, "Fresh <em>bread</em> todayXY", true],
      ["with a mark, typed a moment later", "XY", -1, "XY <em>bread</em> today", true],
    ];
    const marked = html.replace("Fresh bread</h1>", "Fresh <em>bread</em> today</h1>");
    for (const [label, keys, delay, want, em] of cases) {
      const d = await call("/api/artifacts", { type: "design", title: "Heading" });
      await call(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "home.dc.html", entry: { x: 0, y: 0, w: 600, h: 400, title: "Home" }, html: em ? marked : html }] });
      await b.load(S, `${s.url}${d.url}`, { settle: 1000 });
      await run(`localStorage.setItem("oa-asked-agent:${d.id}", "1")`);
      await run(`window.openRender.centerOn(300, 200, 1)`);
      await wait(1200);
      const r = await run(`(() => { const r = document.querySelector('.board[data-file="home.dc.html"]').getBoundingClientRect(); return [r.left, r.top]; })()`);
      const [x, y] = [r[0] + 40 + 60, r[1] + 40 + 24];       // on "Fresh"
      await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none" }, S);
      for (const c of [1, 2]) { await b.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: c }, S); await b.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: c }, S); }
      if (delay === -1) await wait(800);
      for (const k of keys) { await key(k); if (delay > 0) await wait(delay); }
      await wait(600);
      await key("Escape"); await wait(200); await key("Escape");
      let text = "", h1, p;
      for (let i = 0; i < 40; i++) {
        text = await (await fetch(`${s.url}/a/${d.id}/files/project/home.dc.html`)).text();
        [h1, p] = [(text.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1], (text.match(/<p>([\s\S]*?)<\/p>/) || [])[1]];
        if (h1 === want) break;
        await wait(150);
      }
      assert.equal(h1, want, `${label}: the heading`);
      assert.equal(p, "Baked every morning.", `${label}: the paragraph after it is untouched`);
    }
  } finally { b.close(); await s.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});

test("Ask agent with an element picked starts the chat with what it is and where, after words typed there before", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-heading-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const d = await call("/api/artifacts", { type: "design", title: "Ask" });
    await call(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "home.dc.html", entry: { x: 0, y: 0, w: 600, h: 400, title: "Home" }, html: `<!doctype html><html><head><script src="./support.js"></script></head><body style="margin:0;font:16px sans-serif"><main style="padding:40px"><h1 style="margin:0 0 12px;font-size:40px">Grow food</h1><p>Seeds and soil.</p></main></body></html>` }] });
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (e) => (await b.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const until = async (e, what) => { for (let i = 0; i < 60; i++) { const v = await run(e); if (v) return v; await wait(100); } assert.fail(what); };
    const click = async ([x, y], n = 1) => { await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none" }, S); for (let c = 1; c <= n; c++) { await b.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: c }, S); await b.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: c }, S); } };
    await b.load(S, `${s.url}${d.url}`, { settle: 1000 });
    await run(`localStorage.setItem("oa-asked-agent:${d.id}", "1")`);
    await run(`window.openRender.centerOn(300, 200, 1)`);
    await wait(1200);
    const ask = async () => click(await run(`(() => { const r = document.querySelector(".design-tools .ask").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`));
    // nothing picked: the box starts empty
    await ask();
    const box = `document.querySelector("#chat-panel textarea")`;
    await until(`!!${box}`, "the chat opens");
    assert.equal(await run(`${box}.value`), "");
    await run(`(() => { const t = ${box}; t.value = "and make it green"; t.dispatchEvent(new Event("input", { bubbles: true })); return 1; })()`);
    // the heading picked: a double-click opens its words, Escape leaves it picked
    const r = await run(`(() => { const r = document.querySelector('.board[data-file="home.dc.html"]').getBoundingClientRect(); return [r.left + 100, r.top + 64]; })()`);
    await click(r, 2);
    await until(`!!document.querySelector('.board.inspect-editing')`, "the heading's words open");
    await wait(300);
    for (const type of ["rawKeyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }, S);
    await until(`!!document.querySelector('#el-bar')`, "the heading picked, with its bar");
    await ask();
    const v = await until(`${box}?.value.startsWith("About") && ${box}.value`, "the chat starts with what was picked");
    assert.equal(v, `About Heading "Grow food" in Home: and make it green`);
    assert.equal(await run(`document.activeElement === ${box} && ${box}.selectionStart === ${box}.value.length`), true, "the caret is in the box, at the end");
  } finally { b.close(); await s.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});

test("a double-click on a board's name renames it (the press holds the pointer for a move)", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-heading-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const d = await call("/api/artifacts", { type: "design", title: "Names" });
    await call(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "home.dc.html", entry: { x: 0, y: 0, w: 600, h: 400, title: "Home" }, html: "<!doctype html><html><body><h1>Grow food</h1></body></html>" }] });
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (e) => (await b.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }, S)).result?.value;
    await b.load(S, `${s.url}${d.url}`, { settle: 1000 });
    await run(`localStorage.setItem("oa-asked-agent:${d.id}", "1")`);
    await run(`window.openRender.centerOn(300, 200, 1)`);
    await wait(1000);
    const [x, y] = await run(`(() => { const r = document.querySelector('.board-label[data-file="home.dc.html"] .name').getBoundingClientRect(); return [r.left + 10, r.top + r.height / 2]; })()`);
    await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none" }, S);
    for (const c of [1, 2]) { await b.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: c }, S); await b.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: c }, S); }
    await wait(300);
    assert.equal(await run(`document.activeElement?.className + " " + document.activeElement?.value`), "label-input Home", "the name is open to type, all of it picked");
    await b.send("Input.insertText", { text: "Start" }, S);
    for (const type of ["rawKeyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }, S);
    let title = "";
    for (let i = 0; i < 30 && title !== "Start"; i++) { title = (await call(`/api/artifacts/${d.id}/canvas`)).canvas?.boards?.["home.dc.html"]?.title; await wait(100); }
    assert.equal(title, "Start");
  } finally { b.close(); await s.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});

test("a design whose boards are all on pages of their own opens on the first page with something, not on an empty first page", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-heading-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const d = await call("/api/artifacts", { type: "design", title: "Pages" });
    await call(`/api/artifacts/${d.id}/canvas/ops`, { as: "agent", name: "Agent", ops: [{ op: "page.add", page: { id: "app", name: "App" } }, { op: "page.add", page: { id: "site", name: "Site" } }] });
    await call(`/api/artifacts/${d.id}/canvas/ops`, { as: "agent", name: "Agent", ops: [{ op: "board.add", file: "home.dc.html", entry: { page: "app", x: 0, y: 0, w: 390, h: 600, title: "Home" }, html: "<!doctype html><html><body><h1>Grow food</h1></body></html>" }] });
    const empty = await call("/api/artifacts", { type: "design", title: "Empty" });
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (e) => (await b.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const opened = async (url) => { await b.load(S, "about:blank", { settle: 0 }); await b.load(S, `${s.url}${url}`, { settle: 800 }); for (let i = 0; i < 50; i++) { const v = await run(`window.openRender?.view?.page`); if (v) return [v]; await wait(100); } return null; };
    assert.equal((await opened(d.url))[0], "app", "the agent's page, not the empty first one");
    assert.equal((await opened(`${d.url}#page-p1`))[0], "p1", "asked for by name, the empty page opens");
    assert.ok((await opened(empty.url))[0], "an empty design opens its own page");
  } finally { b.close(); await s.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
