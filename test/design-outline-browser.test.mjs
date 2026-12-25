// A thin box with No fill round some artboards (a section drawn round them), in the real page: what lies inside it is taken by
// itself. A press inside an artboard is the artboard's, a selection box begun between them picks them and not the outline, a
// comment made or let go on an artboard is on that artboard; the outline is picked and moved by its line. One round
// nothing is still taken anywhere inside, and so is one with a fill. A box drawn round whole artboards lies behind them, Send to
// back puts a shape there and Bring to front takes it out again, here and in the design exported as a web page; one that
// would vanish behind an artboard stays in front.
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

test("an outline round artboards leaves the presses inside it to them", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-outline-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const d = await call("/api/artifacts", { type: "design", title: "Ferry" }), at = `/api/artifacts/${d.id}`;
    const board = (file, x) => ({ op: "board.add", file, entry: { x, y: 0, w: 300, h: 400, title: file.split(".")[0] }, html: "<!doctype html><html><body><p>Boats</p></body></html>" });
    const box = (id, x, w, fill) => ({ op: "note.add", id, note: { kind: "rect", x, y: -80, w, h: 560, fill, css: { stroke: "#888888", "stroke-width": "2" } } });
    await call(`${at}/canvas/ops`, { ops: [board("one.dc.html", 0), board("two.dc.html", 400), box("round", -60, 820, "transparent"), box("empty", 860, 200, "transparent"), box("full", 1160, 200, "#dde7ff")] });
    const page = (await call(`${at}/canvas`)).canvas.pages[0].id;
    const t = await call(`${at}/comments`, { text: "Too tight", anchor: { board: "one.dc.html", x: 100, y: 200 }, page });
    const { sessionId: S } = await b.page(1440, 900);
    const run = async (e) => (await b.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const mouse = (type, [x, y]) => b.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 }, S);
    // a place of the canvas on the screen
    const on = async (x, y) => run(`(() => { const v = window.openRender.view, r = document.getElementById("stage").getBoundingClientRect(); return [r.left + ${x} * v.z + v.tx, r.top + ${y} * v.z + v.ty]; })()`);
    const click = async (x, y) => { const p = await on(x, y); await mouse("mouseMoved", p); await mouse("mousePressed", p); await mouse("mouseReleased", p); await wait(200); };
    const drag = async (from, to) => { await mouse("mouseMoved", from); await b.send("Input.dispatchMouseEvent", { type: "mousePressed", x: from[0], y: from[1], button: "left", buttons: 1, clickCount: 1 }, S); for (let i = 1; i <= 8; i++) { await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: from[0] + (to[0] - from[0]) * i / 8, y: from[1] + (to[1] - from[1]) * i / 8, button: "left", buttons: 1 }, S); await wait(20); } await wait(500); await mouse("mouseReleased", to); await wait(300); };
    const picked = () => run("[...window.openRender.selection].sort()");
    const place = async (id) => { const n = (await call(`${at}/canvas`)).canvas.notes[id]; return [n.x, n.y]; };
    const until = async (what, want, label) => { let got; for (let i = 0; i < 60; i++) { got = await what(); if (want(got)) return got; await wait(100); } assert.fail(`${label}: ${JSON.stringify(got)}`); };
    await b.load(S, `${s.url}${d.url}`, { settle: 1200 });
    await until(() => run(`!!document.querySelector('.pin[data-thread="${t.id}"]')`), Boolean, "the comment's pin");
    await run("window.openRender.centerOn(650, 200, 0.9)");
    await wait(300);

    await click(150, 350);
    assert.deepEqual(await picked(), ["b:one.dc.html"], "a click inside an artboard picks it");
    await click(350, -60);
    assert.deepEqual(await picked(), [], "one between them and the outline picks nothing");
    await drag(await on(350, 300), await on(450, 360));
    assert.deepEqual(await picked(), ["b:two.dc.html"], "a selection box begun inside the outline picks what it is on, not the outline");
    await drag(await on(340, 300), await on(250, 360));
    assert.deepEqual(await place("round"), [-60, -80], "nothing of this moved the outline");

    // the comment tool and a comment let go
    await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }, S);
    const pin = await run(`(() => { const r = document.querySelector('.pin[data-thread="${t.id}"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    await drag(pin, await on(550, 200));
    const moved = await until(async () => (await call(`${at}/comments`)).threads.find((x) => x.id === t.id).anchor, (a) => a.x !== 100, "the comment moved");
    assert.equal(moved.board, "two.dc.html", "let go on the other artboard, it is on that one");
    assert.equal(moved.note, undefined);
    await run(`document.querySelector("#comments-btn").click()`);
    await click(150, 200);
    await until(() => run(`!!document.querySelector(".c-composer textarea")`), Boolean, "the new comment's box");
    await b.send("Input.insertText", { text: "Bigger" }, S);
    await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" }, S);
    const made = await until(async () => (await call(`${at}/comments`)).threads.find((x) => x.id !== t.id)?.anchor, Boolean, "the new comment");
    assert.equal(made.board, "one.dc.html", "a new comment on an artboard is on it");
    await run(`document.querySelector("#comments-btn").click()`);
    await wait(200);

    // its line picks it, and a drag of the line moves it
    await click(350, -80);
    assert.deepEqual(await picked(), ["n:round"]);
    await drag(await on(350, -80), await on(350, -140));
    await until(() => place("round"), ([, y]) => y < -100, "the outline moved by its line");
    // round nothing, the inside is the box's; and a box with a fill takes every press on it
    await click(960, 200);
    assert.deepEqual(await picked(), ["n:empty"]);
    await click(1260, 200);
    assert.deepEqual(await picked(), ["n:full"]);
  } finally { b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
