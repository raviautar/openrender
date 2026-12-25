// A board small enough on screen to show its picture has no live frame. The first double-click on its words opens them
// for typing, as on a live board; it used to only select them, and the second opened them (viewer/inspect.js editAt
// asked the frame what was under the pointer before there was one).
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

test("on a board showing its picture, the first double-click on a heading opens it for typing", { skip, timeout: 120000 }, async () => {
  const was = process.env.OPENRENDER_BROWSER; process.env.OPENRENDER_BROWSER = chrome;      // the server takes pictures
  const s = await startServer({ watch: false });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-picdbl-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const d = await call("/api/artifacts", { type: "design", title: "Picture" });
    const html = `<!doctype html><html><head><script src="./support.js"></script></head><body style="margin:0;font:16px sans-serif;background:#fff"><main style="padding:40px"><h1 style="margin:0 0 12px;font-size:120px">Fresh bread</h1><p>Baked every morning.</p></main></body></html>`;
    await call(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "home.dc.html", entry: { x: 0, y: 0, w: 1200, h: 800, title: "Home" }, html }] });
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (e) => (await b.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const until = async (e, what, n = 100) => { for (let i = 0; i < n; i++) { const v = await run(e); if (v) return v; await wait(100); } assert.fail(what); };
    await b.load(S, `${s.url}${d.url}`, { settle: 1000 });
    await run(`localStorage.setItem("oa-asked-agent:${d.id}", "1")`);
    const board = `document.querySelector('.board[data-file="home.dc.html"]')`;
    await until(`!!${board}?.querySelector("img.thumb")?.naturalWidth`, "the board's picture is in", 300);
    // 1200 wide at 0.09: 108 px on screen, under where a board with a picture keeps its frame
    await run(`window.openRender.centerOn(600, 400, 0.09)`);
    await until(`!${board}.querySelector("iframe")`, "the picture shown, no live frame");
    await wait(800);
    assert.equal(await run(`!${board}.querySelector("iframe")`), true, "still no live frame at rest");
    const [x, y] = await run(`(() => { const r = ${board}.getBoundingClientRect(), z = r.width / 1200; return [r.left + (40 + 120) * z, r.top + (40 + 60) * z]; })()`);   // on "Fresh"
    await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none" }, S);
    for (const c of [1, 2]) { await b.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: c }, S); await b.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: c }, S); }
    await until(`${board}.classList.contains("inspect-editing")`, "one double-click opens the heading for typing", 80);
    await b.send("Input.insertText", { text: "XY" }, S);
    await wait(400);
    for (let k = 0; k < 2; k++) { for (const type of ["rawKeyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }, S); await wait(200); }
    let h1 = "";
    for (let i = 0; i < 40 && !/XY/.test(h1); i++) { h1 = ((await (await fetch(`${s.url}/a/${d.id}/files/project/home.dc.html`)).text()).match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || ""; await wait(150); }
    assert.match(h1, /XY/, "what was typed is in the heading");
  } finally {
    b.close(); await s.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    if (was === undefined) delete process.env.OPENRENDER_BROWSER; else process.env.OPENRENDER_BROWSER = was;
  }
});
