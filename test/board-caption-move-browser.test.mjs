// A screen dragged by its name takes its own note along: a sticky right under it, no wider than it (as each screen of a
// journey is captioned). A note further down, a wider one, a locked or grouped one, and one under another screen stay;
// one Undo puts both back (viewer/edit.js captionsOf). Deleted, the screen takes its note and the arrows tied to it.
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

test("a screen dragged by its name takes the note right under it along, and nothing else; deleted, that note and its arrows go too", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-caption-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const mouse = (type, x, y, buttons = 1) => b.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons: type === "mouseReleased" ? 0 : buttons, clickCount: 1 }, S);
    const html = (t) => `<!doctype html><html><head><meta charset="utf-8"><script src="./support.js"></script></head><body style="margin:0"><h1>${t}</h1></body></html>`;
    const d = await call("/api/artifacts", { type: "design", title: "Seed swap" });
    await call(`/api/artifacts/${d.id}/canvas/ops`, { ops: [
      { op: "board.add", file: "pick.dc.html", entry: { x: 0, y: 0, w: 300, h: 500, title: "Pick" }, html: html("Pick a seed") },
      { op: "board.add", file: "ask.dc.html", entry: { x: 400, y: 0, w: 300, h: 500, title: "Ask" }, html: html("Ask for it") },
      { op: "note.add", id: "cap", note: { x: 0, y: 520, w: 300, text: "Sees every seed on the street", fill: "yellow" } },
      { op: "note.add", id: "low", note: { x: 0, y: 700, w: 240, text: "Further down" } },
      { op: "note.add", id: "wide", note: { x: 0, y: 530, w: 380, text: "Wider than the screen", fill: "gray" } },
      { op: "note.add", id: "askcap", note: { x: 400, y: 520, w: 300, text: "Under the other screen" } },
      { op: "note.add", id: "held", note: { x: 20, y: 540, w: 200, text: "Locked", locked: true } },
    ] });
    const canvas = async () => (await call(`/api/artifacts/${d.id}/canvas`)).canvas;
    const at = (c) => ({ pick: [c.boards["pick.dc.html"].x, c.boards["pick.dc.html"].y], ...Object.fromEntries(["cap", "low", "wide", "askcap", "held"].map((k) => [k, [c.notes[k].x, c.notes[k].y]])) });
    const was = at(await canvas());
    await b.load(S, `${s.url}${d.url}`, { settle: 900 });
    await run(`localStorage.setItem("oa-asked-agent:${d.id}", "1")`);
    await run(`window.openRender.centerOn(350, 300, 1)`);
    await wait(500);
    const name = await run(`(() => { const r = document.querySelector('.board-label[data-file="pick.dc.html"] .name').getBoundingClientRect(); return [r.left + 8, r.top + r.height / 2]; })()`);
    await mouse("mouseMoved", name[0], name[1], 0);
    await mouse("mousePressed", name[0], name[1]);
    for (let k = 1; k <= 6; k++) { await mouse("mouseMoved", name[0] + (900 * k) / 6, name[1] + (100 * k) / 6); await wait(30); }
    await mouse("mouseReleased", name[0] + 900, name[1] + 100);
    let now;
    for (let i = 0; i < 40; i++) { now = at(await canvas()); if (now.pick[0] !== was.pick[0]) break; await wait(100); }
    assert.deepEqual(now.pick, [was.pick[0] + 900, was.pick[1] + 100], "the screen moved");
    assert.deepEqual(now.cap, [was.cap[0] + 900, was.cap[1] + 100], "its note came along");
    for (const k of ["low", "wide", "askcap", "held"]) assert.deepEqual(now[k], was[k], `${k} stayed`);
    // one Undo puts both back
    await run(`document.querySelector("#stage").focus()`);
    await b.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: process.platform === "darwin" ? 4 : 2 }, S);
    await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: process.platform === "darwin" ? 4 : 2 }, S);
    for (let i = 0; i < 40; i++) { now = at(await canvas()); if (now.pick[0] === was.pick[0]) break; await wait(100); }
    assert.deepEqual(now.pick, was.pick, "Undo: the screen is back");
    assert.deepEqual(now.cap, was.cap, "and its note too, in the same step");

    // Deleted: its note and the arrows tied to it go too, the rest stays; the toast says so; one Undo brings all back
    await call(`/api/artifacts/${d.id}/canvas/ops`, { ops: [
      { op: "note.add", id: "to", note: { kind: "arrow", x: 300, y: 250, x2: 400, y2: 250, from: "b:pick.dc.html", to: "b:ask.dc.html" } },
      { op: "note.add", id: "back", note: { kind: "arrow", x: 400, y: 300, x2: 300, y2: 300, from: "b:ask.dc.html", to: "b:pick.dc.html" } },
      { op: "note.add", id: "free", note: { kind: "arrow", x: 0, y: 900, x2: 200, y2: 900 } },
    ] });
    await wait(800);
    await run(`window.openRender.select && window.openRender.select(["b:pick.dc.html"])`);
    const label = await run(`(() => { const r = document.querySelector('.board-label[data-file="pick.dc.html"] .name').getBoundingClientRect(); return [r.left + 8, r.top + r.height / 2]; })()`);
    await mouse("mouseMoved", label[0], label[1], 0); await mouse("mousePressed", label[0], label[1]); await mouse("mouseReleased", label[0], label[1]);
    await wait(300);
    await b.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 }, S);
    await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 }, S);
    let c;
    for (let i = 0; i < 40; i++) { c = await canvas(); if (!c.boards["pick.dc.html"]) break; await wait(100); }
    assert.ok(!c.boards["pick.dc.html"], "the screen is gone");
    assert.deepEqual(["cap", "to", "back"].filter((k) => c.notes[k]), [], "with its note and both arrows tied to it");
    assert.deepEqual(["low", "wide", "askcap", "held", "free"].filter((k) => !c.notes[k]), [], "the rest stays");
    assert.match(await run(`[...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" | ")`), /Deleted “Pick” with its note and 2 arrows/);
    await b.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: process.platform === "darwin" ? 4 : 2 }, S);
    await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: process.platform === "darwin" ? 4 : 2 }, S);
    for (let i = 0; i < 40; i++) { c = await canvas(); if (c.boards["pick.dc.html"]) break; await wait(100); }
    assert.ok(c.boards["pick.dc.html"] && c.notes.cap && c.notes.to && c.notes.back, "one Undo brings all back");

    // The toast's Undo takes back that delete only: right away it does; after another step it says so and leaves both
    const clickName = async (f) => {
      const r = await run(`(() => { const r = document.querySelector('.board-label[data-file="${f}"] .name').getBoundingClientRect(); return [r.left + 8, r.top + r.height / 2]; })()`);
      await mouse("mouseMoved", r[0], r[1], 0); await mouse("mousePressed", r[0], r[1]); await mouse("mouseReleased", r[0], r[1]);
      await wait(300);
    };
    const press = async (key, code, vk) => { for (const type of ["rawKeyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk }, S); await wait(200); };
    const toastUndo = () => run(`(() => { const t = [...document.querySelectorAll(".toast")].reverse().find((x) => /Deleted “Pick”/.test(x.textContent)); t?.querySelector(".toast-action")?.click(); return !!t; })()`);
    await run(`document.querySelectorAll(".toast").forEach((t) => t.remove())`);
    await clickName("pick.dc.html");
    await press("Backspace", "Backspace", 8);
    for (let i = 0; i < 40; i++) { c = await canvas(); if (!c.boards["pick.dc.html"]) break; await wait(100); }
    assert.ok(await toastUndo(), "the toast is there");
    for (let i = 0; i < 40; i++) { c = await canvas(); if (c.boards["pick.dc.html"]) break; await wait(100); }
    assert.ok(c.boards["pick.dc.html"] && c.notes.cap, "right away: the toast's Undo brings it back");
    await run(`document.querySelectorAll(".toast").forEach((t) => t.remove())`);
    await clickName("pick.dc.html");
    await press("Backspace", "Backspace", 8);
    for (let i = 0; i < 40; i++) { c = await canvas(); if (!c.boards["pick.dc.html"]) break; await wait(100); }
    const askX = c.boards["ask.dc.html"].x;
    await clickName("ask.dc.html");
    await press("ArrowRight", "ArrowRight", 39);          // another step after the delete
    for (let i = 0; i < 40; i++) { c = await canvas(); if (c.boards["ask.dc.html"].x !== askX) break; await wait(100); }
    assert.notEqual(c.boards["ask.dc.html"].x, askX, "the nudge is in");
    assert.ok(await toastUndo(), "the delete's toast is still there");
    await wait(800);
    c = await canvas();
    assert.ok(!c.boards["pick.dc.html"], "the delete stays");
    assert.notEqual(c.boards["ask.dc.html"].x, askX, "and so does the nudge after it");
    assert.match(await run(`[...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" | ")`), /Couldn't undo that: something changed since/);
  } finally { b.close(); await s.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
