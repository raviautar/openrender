// A drag held at the window's edge, in the real page: the view moves on and what is dragged stays under the pointer, so an
// artboard, a comment's pin and a sticky on a whiteboard go further than the window shows in one drag. The wheel does the
// same on the way. One that only passes the edge, or starts there, moves nothing.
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

test("a drag held at the window's edge moves the view on, with what is dragged", { skip, timeout: 150000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-edge-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const d = await call("/api/artifacts", { type: "design", title: "Ferry" }), at = `/api/artifacts/${d.id}`;
    const board = (file, x) => ({ op: "board.add", file, entry: { x, y: 0, w: 300, h: 400, title: file.split(".")[0] }, html: "<!doctype html><html><body><p>Boats</p></body></html>" });
    await call(`${at}/canvas/ops`, { ops: [board("one.dc.html", 0), board("far.dc.html", 3000)] });
    const page = (await call(`${at}/canvas`)).canvas.pages[0].id;
    const t = await call(`${at}/comments`, { text: "Too tight", anchor: { board: "one.dc.html", x: 100, y: 200 }, page });
    const w = await call("/api/artifacts", { type: "whiteboard", title: "Ideas" });
    await call(`/api/artifacts/${w.id}/board/ops`, { ops: [{ op: "item.add", id: "n1", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "Hot showers", fill: "yellow" } }] });
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (e) => (await b.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const mouse = (type, [x, y]) => b.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 }, S);
    const over = ([x, y]) => b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none" }, S);
    const view = () => run("(({ z, tx, ty }) => ({ z, tx, ty }))(window.openRender.view)");
    const go = async (from, to, n = 10) => { for (let i = 1; i <= n; i++) { await mouse("mouseMoved", [from[0] + (to[0] - from[0]) * i / n, from[1] + (to[1] - from[1]) * i / n]); await wait(12); } };
    const spot = (sel) => run(`(() => { const e = ${sel}; if (!e?.getClientRects().length) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    const until = async (what, want, label) => { let got; for (let i = 0; i < 80; i++) { got = await what(); if (want(got)) return got; await wait(100); } assert.fail(`${label}: ${JSON.stringify(got)}`); };
    const off = (p, x, y) => Math.abs(p[0] - x) < 9 && Math.abs(p[1] - y) < 9;      // (it may snap to a neighbour meanwhile)

    await b.load(S, `${s.url}${d.url}`, { settle: 1200 });
    const PIN = `document.querySelector('.pin[data-thread="${t.id}"]')`, NAME = `[...document.querySelectorAll(".board-label")].find((l) => l.textContent.includes("one"))`;
    await until(() => spot(PIN), Boolean, "the comment's pin");
    await run("window.openRender.centerOn(300, 200, 1)");
    await wait(900);      // (the page's later parts come once it is quiet)

    // an artboard, by its name
    const name = await spot(NAME), v0 = await view(), edge = [1276, 420];
    const grip = [name[0] - (0 * v0.z + v0.tx), name[1]];      // the name's middle from the artboard's left
    await over(name); await mouse("mousePressed", name);
    await go(name, edge);
    await wait(120);
    assert.equal((await view()).tx, v0.tx, "on its way over the edge it moves nothing yet");
    await until(view, (v) => v.tx < v0.tx - 500, "held at the edge, the view moves on");
    assert.ok(off(await spot(NAME), ...edge), `the artboard stays under the pointer: ${await spot(NAME)}`);
    await go(edge, [700, 420], 5);
    const v1 = await view();
    await wait(400);
    assert.deepEqual(await view(), v1, "away from the edge it stops");
    // the wheel meanwhile
    await b.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 700, y: 420, deltaX: 120, deltaY: 0, buttons: 1 }, S);
    await until(view, (v) => Math.abs(v.tx - (v1.tx - 120)) < 1, "the wheel moves the view");
    await wait(100);
    assert.ok(off(await spot(NAME), 700, 420), `and the artboard stays under the pointer: ${await spot(NAME)}`);
    await mouse("mouseReleased", [700, 420]);
    const x = await until(async () => (await call(`${at}/canvas`)).canvas.boards["one.dc.html"].x, (n) => n !== 0, "the artboard moved"), v2 = await view();
    assert.ok(Math.abs(x - (700 - grip[0] - v2.tx) / v2.z) < 9, `where it was let go: ${x}`);

    // its comment
    const pin = await spot(PIN), v3 = await view();
    await over(pin); await mouse("mousePressed", pin);
    await go(pin, edge);
    await until(view, (v) => v.tx < v3.tx - 400, "a comment held at the edge moves the view on");
    assert.ok(off(await spot(PIN), ...edge), `the pin stays under the pointer: ${await spot(PIN)}`);
    await go(edge, [900, 420], 5);
    await mouse("mouseReleased", [900, 420]);
    await until(async () => (await call(`${at}/comments`)).threads[0].anchor, (a) => a.board !== "one.dc.html" || a.x > 300, "the comment moved");
    await wait(300);
    assert.equal((await call(`${at}/canvas`)).canvas.boards["one.dc.html"].x, x, "and nothing under it did");

    // begun at the edge: the view stays
    await run("window.openRender.centerOn(3000 - 600, 200, 1)");
    await wait(300);
    const v4 = await view();
    await over([1270, 700]); await mouse("mousePressed", [1270, 700]);
    await go([1270, 700], [1262, 660], 4);
    await wait(700);
    assert.deepEqual(await view(), v4, "a selection box begun at the edge moves nothing");
    await mouse("mouseReleased", [1262, 660]);

    // a sticky on a whiteboard
    await b.load(S, `${s.url}${w.url}`, { settle: 1200 });
    await run("window.openRender.centerOn(90, 90, 1)");
    await wait(900);
    const NOTE = `document.querySelector(".wb-item")`, note = await until(() => spot(NOTE), Boolean, "the sticky"), v5 = await view();
    await over(note); await mouse("mousePressed", note);
    await go(note, edge);
    await until(view, (v) => v.tx < v5.tx - 400, "a sticky held at the edge moves the view on");
    assert.ok(off(await spot(NOTE), ...edge), `the sticky stays under the pointer: ${await spot(NOTE)}`);
    await go(edge, [700, 420], 5);
    await mouse("mouseReleased", [700, 420]);
    await until(async () => (await call(`/api/artifacts/${w.id}/board`)).board.items.n1.x, (n) => n > 400, "the sticky moved");
  } finally { b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
