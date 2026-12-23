// By hand in a real Chrome: a sticky with a comment on it, right-click, Turn into, Rectangle: it is a rectangle in the
// same place with the same words, the comment's pin is still on it, and one Undo makes it a sticky again
// (viewer/edit.js turnItem). Needs Chrome (skipped without it), OPENRENDER_TEST_BROWSER=0 skips it too.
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

test("a sticky turned into a rectangle by hand keeps its place, words and comment; Undo turns it back", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-note-kind-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body, method = body ? "POST" : "GET") => (await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const d = await call("/api/artifacts", { type: "design", title: "Turn into" });
    await call(`/api/artifacts/${d.id}/canvas/ops`, { ops: [
      { op: "board.add", file: "a.dc.html", entry: { x: 0, y: 0, w: 390, h: 600, title: "A" }, html: "<!doctype html><html><body><h1>A</h1></body></html>" },
      { op: "note.add", id: "card", note: { x: 0, y: 700, w: 300, text: "I want to book my bike", fill: "purple" } },
    ] });
    const t = await call(`/api/artifacts/${d.id}/comments`, { text: "Washed out", anchor: { note: "card", x: 40, y: 10 } });
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const until = async (expr, what) => { for (let i = 0; i < 80; i++) { if (await run(expr)) return; await wait(100); } assert.fail(what); };
    const mouse = (type, x, y, button = "left") => b.send("Input.dispatchMouseEvent", { type, x, y, button, buttons: type === "mouseReleased" ? 0 : button === "right" ? 2 : 1, clickCount: 1 }, S);
    const click = async (x, y, button = "left") => { await mouse("mouseMoved", x, y); await mouse("mousePressed", x, y, button); await mouse("mouseReleased", x, y, button); };
    const menuItem = async (label) => {
      await until(`!![...document.querySelectorAll(".menu button")].find((e) => e.textContent.trim().startsWith(${JSON.stringify(label)}))`, `the menu has ${label}`);
      const at = await run(`(() => { const r = [...document.querySelectorAll(".menu button")].find((e) => e.textContent.trim().startsWith(${JSON.stringify(label)})).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      await click(...at);
    };
    await b.load(S, `${s.url}/a/${d.id}`, { settle: 1200 });
    await run(`window.openRender.centerOn(150, 720, 1)`);
    await wait(400);
    const at = await run(`(() => { const r = document.querySelector(".note-sticky").getBoundingClientRect(); return [r.x + r.width - 30, r.y + r.height / 2]; })()`);
    await click(...at, "right");
    await menuItem("Turn into");
    await menuItem("Rectangle");
    const note = async () => (await call(`/api/artifacts/${d.id}/canvas`)).canvas.notes.card;
    let n;
    for (let i = 0; i < 40 && (n = await note()).kind !== "rect"; i++) await wait(100);
    assert.equal(n.kind, "rect", JSON.stringify(n));
    assert.deepEqual([n.x, n.y, n.w, n.text, n.fill], [0, 700, 300, "I want to book my bike", "purple"]);
    assert.ok(n.h > 30 && n.h < 200, `as tall as it was drawn: ${n.h}`);
    await until(`!!document.querySelector(".note-box")`, "drawn as a rectangle");
    assert.equal((await call(`/api/artifacts/${d.id}/comments`)).threads.find((x) => x.id === t.id).anchor.note, "card");
    const onIt = await run(`(() => { const p = document.querySelector('.pin[data-thread="${t.id}"]').getBoundingClientRect(), r = document.querySelector(".note-box").getBoundingClientRect(); return p.left >= r.left - 2 && p.bottom <= r.bottom + 2 && p.bottom >= r.top - 2; })()`);
    assert.ok(onIt, "the pin is still on it");
    await run(`document.querySelector("#stage").focus()`);
    await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: process.platform === "darwin" ? 4 : 2 }, S);
    await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: process.platform === "darwin" ? 4 : 2 }, S);
    for (let i = 0; i < 40 && (n = await note()).kind; i++) await wait(100);
    assert.equal(n.kind, undefined, "one Undo: a sticky again");
    assert.equal(n.h, undefined);

    // Its words emptied as a rectangle (a shape without words stays) while somebody else turns it into a sticky: it stays.
    await call(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "note.update", id: "card", set: { kind: "rect", w: 300, h: 80 } }] });
    await until(`!!document.querySelector(".note-box")`, "a rectangle again");
    const r = await run(`(() => { const r = document.querySelector(".note-box").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const c of [1, 2]) { await mouse("mouseMoved", ...r); await b.send("Input.dispatchMouseEvent", { type: "mousePressed", x: r[0], y: r[1], button: "left", buttons: 1, clickCount: c }, S); await b.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: r[0], y: r[1], button: "left", buttons: 0, clickCount: c }, S); }
    await until(`!!document.querySelector("textarea.note-edit")`, "its words open");
    await run(`(() => { const ta = document.querySelector("textarea.note-edit"); ta.value = ""; ta.dispatchEvent(new Event("input")); return true; })()`);
    await call(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "note.update", id: "card", set: { kind: null, w: 300, h: null } }] });
    await wait(1000);
    await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }, S);
    await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }, S);
    await wait(1500);
    n = await note();
    assert.ok(n, "not deleted");
    assert.equal(n.kind, undefined, JSON.stringify(n));
    assert.equal((await call(`/api/artifacts/${d.id}/comments`)).threads.find((x) => x.id === t.id).anchor.note, "card");
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
