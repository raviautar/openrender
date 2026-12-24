// Dragging a comment's pin in a real Chrome, on a design, a whiteboard and a slide: the comment moves and nothing under
// it does (viewer/comments.js, PATCH .../comments/<thread>). The same in a fake page is comment-drag.test.mjs; this one
// has the browser's own pointer, frames and pages. Needs Chrome (skipped without it), OPENRENDER_TEST_BROWSER=0 skips it too.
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

test("a pin dragged on a design, a whiteboard and a slide moves the comment, and only the comment", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-comment-drag-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const call = async (p, body, method = body ? "POST" : "GET") => (await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
    const design = await call("/api/artifacts", { type: "design", title: "Pins on a design" });
    await call(`/api/artifacts/${design.id}/canvas/ops`, { ops: [{ op: "board.add", file: "today.dc.html", entry: { x: 0, y: 0, w: 390, h: 600, title: "Today" }, html: "<!doctype html><html><body><h1>Today</h1><p>Clean swell</p></body></html>" }] });
    const board = await call("/api/artifacts", { type: "whiteboard", title: "Pins on a board" });
    await call(`/api/artifacts/${board.id}/board/ops`, { ops: [{ op: "item.add", id: "n1", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "Hot showers", fill: "yellow" } }] });
    const deck = await call("/api/artifacts", { type: "slides", title: "Pins on a slide" });
    await call(`/api/artifacts/${deck.id}/deck/ops`, { ops: [{ op: "slide.add", id: "one", layout: "title", text: { title: "Garden plan", subtitle: "Spring" } }] });
    const cases = [
      [design, { board: "today.dc.html", x: 60, y: 80 }, "canvas", (j) => j.canvas],
      [board, { item: "n1", x: 40, y: 40 }, "board", (j) => j.board],
      [deck, { board: "one", x: 300, y: 200 }, "deck", (j) => j.deck],
    ];
    for (const [a, anchor, what, body] of cases) {
      const t = await call(`/api/artifacts/${a.id}/comments`, { text: "Too loud", anchor, page: "p1" });
      const before = JSON.stringify(body(await call(`/api/artifacts/${a.id}/${what}`)));
      const { sessionId, targetId } = await b.page(1280, 800);
      const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
      await b.load(sessionId, `${s.url}${a.url}`, { settle: 800 });
      let at = null;
      for (let i = 0; i < 100 && !at; i++) {
        at = await run(`(() => { const p = document.querySelector('.pin[data-thread="${t.id}"]'); if (!p || !p.offsetParent) return null; const r = p.getBoundingClientRect(); return r.width ? [r.left + r.width / 2, r.top + r.height / 2] : null; })()`);
        if (!at) await wait(100);
      }
      assert.ok(at, `${a.type}: the pin is on the page`);
      await wait(400);
      const mouse = (type, x, y) => b.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 }, sessionId);
      await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: at[0], y: at[1], button: "none" }, sessionId);
      const view = () => run("(() => { const v = window.openRender?.view; return v ? [Math.round(v.tx), Math.round(v.ty), v.z] : null; })()");
      const v0 = await view();
      await mouse("mousePressed", at[0], at[1]);
      // (a trackpad's scroll still coming in, in the first part of the drag: the page holds still)
      for (let k = 1; k <= 10; k++) { await mouse("mouseMoved", at[0] + 15 * k, at[1] + 9 * k); if (k <= 4) await b.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: at[0] + 15 * k, y: at[1] + 9 * k, deltaX: 3, deltaY: 5, buttons: 1 }, sessionId); await wait(16); }
      await mouse("mouseReleased", at[0] + 150, at[1] + 90);
      assert.deepEqual(await view(), v0, `${a.type}: the page didn't move under the comment`);
      let moved = null;
      for (let i = 0; i < 50 && !moved; i++) {
        const now = (await call(`/api/artifacts/${a.id}/comments`)).threads.find((x) => x.id === t.id).anchor;
        if (JSON.stringify(now) !== JSON.stringify(anchor) && now.x !== anchor.x) moved = now; else await wait(100);
      }
      assert.ok(moved, `${a.type}: the comment moved`);
      await wait(300);
      assert.equal(JSON.stringify(body(await call(`/api/artifacts/${a.id}/${what}`))), before, `${a.type}: nothing under the pin moved`);
      await b.send("Target.closeTarget", { targetId }).catch(() => {});
    }
  } finally { b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});

test("zoomed out, a pin that hangs below its point by a board's name stays under the pointer when let go", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-comment-drag-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
    const a = await call("/api/artifacts", { type: "design", title: "Pins zoomed out" });
    await call(`/api/artifacts/${a.id}/canvas/ops`, { ops: [{ op: "board.add", file: "today.dc.html", entry: { x: 0, y: 0, w: 600, h: 800, title: "Today" }, html: "<!doctype html><html><body><h1>Today</h1><p>Clean swell</p></body></html>" }] });
    const t = await call(`/api/artifacts/${a.id}/comments`, { text: "Near the top", anchor: { board: "today.dc.html", x: 80, y: 60 }, page: "p1" });
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const pinAt = `(() => { const p = document.querySelector('.pin[data-thread="${t.id}"]'); const r = p?.getBoundingClientRect(); return r?.width ? [r.left + r.width / 2, r.top + r.height / 2, p.classList.contains("below")] : null; })()`;
    const look = async () => { await run(`window.openRender.centerOn(300, 400, 0.25)`); await wait(900); return run(pinAt); };
    await b.load(S, `${s.url}${a.url}`, { settle: 1000 });
    const at = await look();
    assert.ok(at?.[2], "near the board's name, zoomed out, the pin hangs below its point");
    const mouse = (type, x, y) => b.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 }, S);
    await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: at[0], y: at[1], button: "none" }, S);
    await mouse("mousePressed", at[0], at[1]);
    for (let k = 1; k <= 8; k++) { await mouse("mouseMoved", at[0] + 7 * k, at[1] + 5 * k); await wait(16); }
    await mouse("mouseReleased", at[0] + 56, at[1] + 40);
    for (let i = 0; i < 40; i++) { if ((await call(`/api/artifacts/${a.id}/comments`)).threads[0].anchor.x !== 80) break; await wait(100); }
    await wait(400);
    for (const when of ["let go", "after a reload"]) {
      if (when !== "let go") await b.load(S, `${s.url}${a.url}`, { settle: 1000 });
      const now = when === "let go" ? await run(pinAt) : await look();
      assert.ok(Math.abs(now[0] - (at[0] + 56)) <= 4 && Math.abs(now[1] - (at[1] + 40)) <= 4, `${when}: the pin is where it was let go (${now} for ${[at[0] + 56, at[1] + 40]})`);
    }
  } finally { b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
