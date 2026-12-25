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

test("a shape behind the artboards: drawn round them, sent to the back, brought to the front", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-behind-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const d = await call("/api/artifacts", { type: "design", title: "Ferry" }), at = `/api/artifacts/${d.id}`;
    const board = (file, x) => ({ op: "board.add", file, entry: { x, y: 0, w: 300, h: 400, title: file.split(".")[0] }, html: "<!doctype html><html><body><p>Boats</p></body></html>" });
    const box = (id, x, y, w, h) => ({ op: "note.add", id, note: { kind: "rect", x, y, w, h, fill: "#dde7ff" } });
    await call(`${at}/canvas/ops`, { ops: [board("one.dc.html", 0), board("two.dc.html", 400), box("over", 600, 300, 300, 200), box("in", 40, 40, 100, 100)] });
    const { sessionId: S } = await b.page(1440, 900);
    const run = async (e) => (await b.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const mouse = (type, [x, y], held = type !== "mouseReleased") => b.send("Input.dispatchMouseEvent", { type, x, y, button: held || type === "mouseReleased" ? "left" : "none", buttons: held ? 1 : 0, clickCount: 1 }, S);
    const key = async (k, code, vk) => { await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, text: k.length === 1 ? k : undefined }, S); await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk }, S); await wait(150); };
    const on = async (x, y) => run(`(() => { const v = window.openRender.view, r = document.getElementById("stage").getBoundingClientRect(); return [r.left + ${x} * v.z + v.tx, r.top + ${y} * v.z + v.ty]; })()`);
    const click = async (x, y) => { const p = await on(x, y); await mouse("mouseMoved", p, false); await mouse("mousePressed", p); await mouse("mouseReleased", p); await wait(200); };
    const drag = async (from, to) => { await mouse("mouseMoved", from, false); await mouse("mousePressed", from); for (let i = 1; i <= 8; i++) { await mouse("mouseMoved", [from[0] + (to[0] - from[0]) * i / 8, from[1] + (to[1] - from[1]) * i / 8]); await wait(20); } await mouse("mouseReleased", to); await wait(300); };
    const picked = () => run("[...window.openRender.selection].sort()");
    const notes = async () => (await call(`${at}/canvas`)).canvas.notes;
    const until = async (what, want, label) => { let got; for (let i = 0; i < 60; i++) { got = await what(); if (want(got)) return got; await wait(100); } assert.fail(`${label}: ${JSON.stringify(got)}`); };
    // what is painted on top: the shape's or the artboard's z
    const above = (id, file) => run(`Number(document.querySelector('[data-note="${id}"]').style.zIndex) > Number(document.querySelector('.board[data-file="${file}"]').style.zIndex)`);
    await b.load(S, `${s.url}${d.url}`, { settle: 1200 });
    await until(() => run(`!!document.querySelector('[data-note="over"]')`), Boolean, "the shapes");
    await run("window.openRender.centerOn(400, 200, 0.8)");
    await wait(900);

    // drawn round the two artboards
    await key("r", "KeyR", 82);
    await drag(await on(-60, -100), await on(960, 540));
    const id = await until(async () => Object.entries(await notes()).find(([k]) => !["over", "in"].includes(k))?.[0], Boolean, "the box drawn");
    assert.equal((await notes())[id].behind, true, "a box round whole artboards lies behind them");
    assert.equal(await above(id, "one.dc.html"), false);
    await key("Escape", "Escape", 27);
    await click(200, 300);
    assert.deepEqual(await picked(), ["b:one.dc.html"], "and leaves the presses on them to them");
    await key("Escape", "Escape", 27);
    const place = async () => { const n = (await notes())[id]; return [n.x, n.y]; }, was = await place();
    await drag(await on(350, 350), await on(420, 380));
    assert.deepEqual(await picked(), ["b:two.dc.html"], "a drag on it between them draws a selection box");
    assert.deepEqual(await place(), was);
    await click(350, 200);
    assert.deepEqual(await picked(), [`n:${id}`], "a click there picks it");
    await drag(await on(350, 200), await on(380, 230));
    await until(place, ([x]) => x !== was[0], "and picked, it moves");
    await key("Escape", "Escape", 27);

    // sent to the back, and brought to the front
    assert.equal(await above("over", "two.dc.html"), true);
    await click(800, 450);
    assert.deepEqual(await picked(), ["n:over"]);
    await key("[", "BracketLeft", 219);
    await until(async () => (await notes()).over.behind, (v) => v === true, "Send to back puts it behind the artboard");
    assert.equal(await above("over", "two.dc.html"), false);
    const page = await (await fetch(`${s.url}${at}/export?format=html`)).text();
    fs.writeFileSync(path.join(dir, "ferry.html"), page);
    await key("]", "BracketRight", 221);
    await until(async () => (await notes()).over.behind, (v) => !v, "Bring to front takes it out");
    assert.equal(await above("over", "two.dc.html"), true);
    await key("Escape", "Escape", 27);
    await click(90, 90);
    assert.deepEqual(await picked(), ["n:in"]);
    await key("[", "BracketLeft", 219);
    await wait(500);
    assert.ok(!(await notes()).in.behind, "one inside an artboard would vanish: it stays in front");

    // the web page it is exported as, taken while the shape lay behind
    await b.load(S, `file://${path.join(dir, "ferry.html")}`, { settle: 800 });
    await until(() => run(`document.querySelectorAll(".note-box").length`), (n) => n === 3, "its shapes");
    const z = await run(`(() => { const z = (e) => Number(e.style.zIndex), boards = [...document.querySelectorAll(".board")].map(z); return [...document.querySelectorAll(".note-box")].map((e) => z(e) < Math.min(...boards)); })()`);
    assert.deepEqual(z.sort(), [false, true, true], "in the exported page the two lie behind as well");
  } finally { b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
