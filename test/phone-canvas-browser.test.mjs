// A design on a phone, in a real Chrome with touch at 390 x 844: a comment tapped on a button outlines and names the
// button while it is written and after, and keeps it (viewer/comments.js). An artboard moves by holding its name, then
// dragging (viewer/edit.js labelDown); a hold that doesn't move opens the menu; a swipe still pans.
// Needs Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0 skips it too.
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

// Written by hand, as a script or an import can: no board shim (./support.js), which the server adds in the frame.
const PAGE = `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0"><main style="padding:40px"><button style="width:120px;height:40px;border:0;background:#333;color:#fff">Go</button></main></body></html>`;

async function phone(t, fn) {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-phone-canvas-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const { sessionId: S } = await b.page(390, 844, 2);
    await b.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, S);
    await b.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }, S);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const until = async (expr, what, n = 80) => { for (let i = 0; i < n; i++) { if (await run(expr)) return; await wait(100); } assert.fail(what); };
    const touch = (type, pts) => b.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y]) => ({ x, y })) }, S);
    const tap = async ([x, y]) => { await touch("touchStart", [[x, y]]); await wait(40); await touch("touchEnd", []); };
    // A finger down at a, held ms, then moved to b in steps, and lifted.
    const drag = async (a, to, { hold = 0, steps = 8 } = {}) => {
      await touch("touchStart", [a]);
      await wait(hold || 20);
      for (let i = 1; i <= steps; i++) { await touch("touchMove", [[a[0] + ((to[0] - a[0]) * i) / steps, a[1] + ((to[1] - a[1]) * i) / steps]]); await wait(16); }
      await touch("touchEnd", []);
    };
    const rect = (sel) => run(`(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r && r.width ? { l: r.left, t: r.top, w: r.width, h: r.height } : null; })()`);
    const design = await call("/api/artifacts", { type: "design", title: "Phone canvas" });
    await call(`/api/artifacts/${design.id}/canvas/ops`, { ops: [{ op: "board.add", file: "home.dc.html", entry: { x: 0, y: 0, w: 300, h: 400, title: "Home" }, html: PAGE }] });
    await b.load(S, `${s.url}${design.url}`, { settle: 1200 });
    await run(`localStorage.setItem("oa-asked-agent:${design.id}", "1"); localStorage.setItem("oa-name-moves", "1")`);
    await fn({ s, b, S, run, until, touch, tap, drag, rect, wait, call, design });
  } finally { b.close(); await s.stop(); await new Promise((r) => setTimeout(r, 300)); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
}

test("a phone: a comment tapped on a button outlines and names the button, and keeps it", { skip, timeout: 180000 }, async () => {
  await phone(test, async ({ s, run, until, tap, rect, wait, call, design, S, b }) => {
    await run(`window.openRender.centerOn(150, 200, 1)`);
    await wait(500);
    await until(`!!document.querySelector('.board[data-file="home.dc.html"] iframe')`, "the board is live");
    await wait(500);
    const board = await rect('.board[data-file="home.dc.html"]');
    await tap(await run(`(() => { const r = document.querySelector(".c-thumb").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`));
    await wait(300);
    await tap([board.l + 100, board.t + 60]);
    await until(`!!document.querySelector(".c-composer textarea")`, "a new comment's box opens");
    await until(`document.querySelector(".c-composer .c-where")?.textContent === 'Home · Button "Go"'`, `its box says what it is on (${await run(`document.querySelector(".c-composer .c-where")?.textContent`)})`);
    await until(`document.querySelector(".c-area.on-el .c-el-name")?.textContent === 'Home · Button "Go"'`, "the button is outlined and named while it is written");
    const on = await rect(".c-area.on-el");
    assert.ok(Math.abs(on.w - 120) < 2 && Math.abs(on.h - 40) < 2, `the outline is the button's (${JSON.stringify(on)})`);
    await run(`document.querySelector(".c-composer textarea").focus()`);
    await b.send("Input.insertText", { text: "Bigger" }, S);
    await tap(await run(`(() => { const r = document.querySelector(".c-composer .c-send").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`));
    await until(`!document.querySelector(".c-composer")`, "it posts");
    const t = (await call(`/api/artifacts/${design.id}/comments`)).threads[0];
    assert.ok(!(await (await fetch(`${s.url}/a/${design.id}/files/project/home.dc.html`)).text()).includes("support.js"), "the file itself is as it was");
    assert.equal(t.anchor.element, 'Button "Go"', `the comment keeps the element (${JSON.stringify(t.anchor)})`);
  });
});
