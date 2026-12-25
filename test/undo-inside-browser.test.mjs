// Undo inside an artboard, in the real page: what is typed over or deleted comes back in the file byte for byte, and on
// the page as it was (an icon in front of its word, a dash as a dash), and the step before it can be undone too
// (viewer/inspect.js, dc-shim.js, board-source.js, canvas-undo.js).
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
const HTML = `<!doctype html><html><head><script src="./support.js"></script></head><body style="margin:0;font:16px sans-serif"><main style="padding:40px">
<h1 style="margin:0 0 20px;font-size:32px">Fresh bread &mdash; &copy; 2026</h1>
<button style="height:60px;width:260px;font-size:20px"><svg width="40" height="40" viewBox="0 0 40 40"><rect width="40" height="40" fill="#c30"/></svg> Buy <b>now</b> today</button>
</main></body></html>`;

test("undo inside an artboard gives back the file and the page as they were, then the step before", { skip, timeout: 180000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-undo-inside-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", "--disable-features=IsolateSandboxedIframes", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (e, more = {}) => (await b.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true, ...more }, S)).result?.value;
    const press = async (key, code, vk, modifiers = 0, commands) => { for (const type of ["rawKeyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, modifiers, ...(commands && type === "rawKeyDown" ? { commands } : {}) }, S); };
    const undo = () => press("z", "KeyZ", 90, 4), redo = () => press("z", "KeyZ", 90, 12), escape = () => press("Escape", "Escape", 27), del = () => press("Backspace", "Backspace", 8);
    const type = async (words) => { for (const k of words) { const o = { key: k, text: k, code: `Key${k.toUpperCase()}`, windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0) }; await b.send("Input.dispatchKeyEvent", { type: "keyDown", ...o }, S); await b.send("Input.dispatchKeyEvent", { type: "keyUp", ...o, text: undefined }, S); } };
    const click = async (x, y, times = 1) => { await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none" }, S); for (let c = 1; c <= times; c++) for (const type of ["mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: c }, S); };
    const d = await call("/api/artifacts", { type: "design", title: "Undo" });
    await call(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "home.dc.html", entry: { x: 0, y: 0, w: 600, h: 400, title: "Home" }, html: HTML }] });
    const file = async (f = "home.dc.html") => (await fetch(`${s.url}/a/${d.id}/files/project/${f}`)).text();
    const boards = async () => Object.keys((await call(`/api/artifacts/${d.id}/canvas`)).canvas.boards);
    // what the artboard's own frame shows: its heading, and its button's children in order
    let born = 0;                       // when the frame shown was loaded
    const shows = async () => {
      const { frameTree } = await b.send("Page.getFrameTree", {}, S);
      for (const f of (function all(t) { return [t, ...(t.childFrames || []).flatMap(all)]; })(frameTree).slice(1)) {
        const { executionContextId: contextId } = await b.send("Page.createIsolatedWorld", { frameId: f.frame.id }, S).catch(() => ({}));
        const v = contextId && await run(`(() => { const h = document.querySelector("h1"), k = document.querySelector("button"); return h && k ? JSON.stringify([h.textContent, [...k.childNodes].map((n) => n.nodeType === 3 ? n.data.trim() : n.localName).filter(Boolean), performance.timeOrigin]) : null; })()`, { contextId }).catch(() => null);
        if (v) { const [words, inside, at] = JSON.parse(v); born = at; return [words, inside]; }
      }
      return null;
    };
    const until = async (what, want, label) => { let got; for (let i = 0; i < 60; i++) { got = await what(); if (typeof want === "function" ? want(got) : JSON.stringify(got) === JSON.stringify(want)) return got; await wait(150); } typeof want === "function" ? assert.fail(`${label}: ${JSON.stringify(got)}`) : assert.deepEqual(got, want, label); };
    await b.load(S, `${s.url}${d.url}`, { settle: 1000 });
    await run(`localStorage.setItem("oa-asked-agent:${d.id}", "1")`);
    await run(`window.openRender.centerOn(300, 200, 1)`);
    await wait(1200);
    const at = await run(`(() => { const r = document.querySelector('.board[data-file="home.dc.html"]').getBoundingClientRect(); return [r.left, r.top]; })()`);
    const FIRST = ["Fresh bread — © 2026", ["svg", "Buy", "b", "today"]];
    await until(shows, FIRST, "to begin with");

    // words typed over
    await click(at[0] + 100, at[1] + 58, 2);
    await wait(500);
    await press("a", "KeyA", 65, 4, ["selectAll"]);
    await type("XY");
    await wait(400);
    await escape(); await wait(200); await escape();
    await until(file, (t) => t.includes(">XY</h1>"), "typed over");
    await undo();
    await until(file, HTML, "the file after undoing the words");
    await until(shows, FIRST, "the page after undoing the words");
    await redo();
    await until(file, (t) => t.includes(">XY</h1>"), "redone");
    await undo();
    await until(file, HTML, "the file after undoing them again");

    // the icon in the button, deleted
    const icon = [at[0] + 40 + 70, at[1] + 40 + 37 + 20 + 30];
    await click(...icon, 2);
    await wait(500);
    await del();
    await until(file, (t) => !t.includes("<svg"), "the icon deleted");
    await until(shows, [FIRST[0], ["Buy", "b", "today"]], "the page without it");
    const loaded = born;
    await undo();
    await until(file, HTML, "the file with the icon back");
    await until(shows, FIRST, "the page with the icon in front of its word");
    await wait(600);
    assert.deepEqual([await shows(), born], [FIRST, loaded], "put back in the page that is there, not loaded again");

    // the artboard duplicated, something in the copy deleted, both undone
    await escape(); await escape(); await wait(200);
    await run(`window.openRender.select?.("board", "home.dc.html")`);
    await click(at[0] + 550, at[1] + 380);
    await wait(300);
    await press("d", "KeyD", 68, 4);
    const two = await until(boards, (l) => l.length === 2, "duplicated"), copy = two.find((f) => f !== "home.dc.html"), was = await file(copy);
    await wait(1200);
    const c = await run(`(() => { const r = document.querySelector('.board[data-file=${JSON.stringify(copy)}]').getBoundingClientRect(); return [r.left, r.top, r.width / 600]; })()`);
    await click(c[0] + 100 * c[2], c[1] + 58 * c[2]);
    await wait(500);
    await click(c[0] + 100 * c[2], c[1] + 58 * c[2], 2);
    await wait(500);
    await press("a", "KeyA", 65, 4, ["selectAll"]);
    await type("XY");
    await wait(400);
    await escape(); await wait(200); await escape();
    await until(() => file(copy), (t) => t.includes(">XY</h1>"), "typed in the copy");
    await undo();
    await until(() => file(copy), was, "the copy as it was made");
    await undo();
    await until(boards, ["home.dc.html"], "the copy gone again");
    assert.equal(await file(), HTML);
  } finally { b.close(); await s.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
