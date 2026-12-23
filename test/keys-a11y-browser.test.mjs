// A design and a whiteboard by keyboard alone, as a screen reader hears them (keyboard.js, whiteboard.js, comments.js),
// from a walk where each of these made someone stop: the board's canvas was called "Design" and neither canvas said how
// to get about in it; on a board Tab went along every section, note and vote sticker of the page in one reading order,
// so notes of different sections came mixed and each dot was a stop; and a comment pin off the screen took the focus
// without coming into view. Read from Chrome's own accessibility tree. Needs Chrome (skipped without it),
// OPENRENDER_TEST_BROWSER=0 skips it too.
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

test("by keyboard: each canvas says what it is and how to move; a board goes section by section; a pin comes into view", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-keys-a11y-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const { sessionId } = await b.page(1280, 800);
    await b.send("Accessibility.enable", {}, sessionId);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const until = async (expr, ms = 10000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(100)) { const v = await run(expr); if (v) return v; } return run(expr); };
    const CODES = { Tab: 9, Enter: 13, F10: 121 };
    const key = async (k, shift = false) => {
      for (const type of ["rawKeyDown", ...(k === "Enter" ? ["char"] : []), "keyUp"]) {
        await b.send("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: CODES[k], modifiers: shift ? 8 : 0, ...(type === "char" ? { text: "\r" } : {}) }, sessionId);
      }
      await wait(60);
    };
    // The focused element as the accessibility tree has it.
    const focused = async () => {
      const o = await b.send("Runtime.evaluate", { expression: "document.activeElement" }, sessionId);
      const t = await b.send("Accessibility.getPartialAXTree", { objectId: o.result.objectId, fetchRelatives: false }, sessionId);
      const n = t.nodes.find((x) => !x.ignored) || {};
      return { role: n.role?.value, name: n.name?.value, description: n.description?.value };
    };
    const tabTo = async (expr) => { for (let i = 0; i < 60 && !(await run(expr)); i++) await key("Tab"); return run(expr); };
    const heard = (re) => until(`(() => { const t = document.querySelector(".say")?.textContent || ""; return ${re}.test(t) ? t : ""; })()`, 4000);

    // A design: two artboards far apart, a comment on the first.
    const d = await post("/api/artifacts", { type: "design", title: "Swell" });
    const screen = '<!doctype html><html><body><h1>Today</h1><a href="#">See the spot</a></body></html>';
    await post(`/api/artifacts/${d.id}/canvas/ops`, { ops: [
      { op: "board.add", file: "today.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "Today" }, html: screen },
      { op: "board.add", file: "far.dc.html", entry: { x: 4000, y: 3000, w: 390, h: 844, title: "Far" }, html: screen },
    ] });
    await post(`/api/artifacts/${d.id}/comments`, { text: "Too loud", anchor: { board: "today.dc.html", x: 60, y: 120 }, page: "p1" });
    await b.load(sessionId, `${s.url}${d.url}`, { settle: 500 });
    await until("!!window.openRender?.setView");
    await run("window.openRender.setView(1, 40, 80)");
    await until(`!!document.querySelector(".pin[data-thread]")`);
    assert.ok(await tabTo("document.activeElement?.id === 'stage'"), "the canvas is a Tab stop");
    const canvas = await focused();
    assert.deepEqual([canvas.role, canvas.name], ["application", "Design"]);
    assert.match(canvas.description || "", /^Tab goes from one artboard or note to the next, Return goes into it, Shift\+Return comes back out\./);
    // Tab goes along the artboards and the view goes with it, to the far one last; then the tools and the zoom.
    assert.ok(await tabTo(`document.activeElement?.id === "zoom-button"`));
    const off = await run(`(() => { const r = document.querySelector(".pin[data-thread]").getBoundingClientRect(); return r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight; })()`);
    assert.ok(off, "the pin is off the screen");
    await key("Tab");
    assert.ok(await run(`!!document.activeElement?.matches?.(".pin[data-thread]")`), "the pin is the next Tab stop");
    const seen = await until(`(() => { const r = document.activeElement.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()`, 3000);
    assert.ok(seen, "got to by Tab, the pin comes into view");

    // A whiteboard: two sections, a vote on a note, a loose text.
    const w = await post("/api/artifacts", { type: "whiteboard", title: "Brainstorm" });
    const note = (x, y, text, parent) => ({ kind: "sticky", x, y, w: 180, h: 180, text, fill: "yellow", parent });
    await post(`/api/artifacts/${w.id}/board/ops`, { ops: [
      { op: "item.add", id: "s1", item: { kind: "section", x: 0, y: 0, w: 460, h: 260, title: "People" } },
      { op: "item.add", id: "n1", item: note(24, 40, "Buddy finder", "s1") },
      { op: "item.add", id: "n2", item: note(228, 40, "Group chat", "s1") },
      { op: "item.add", id: "v1", item: { kind: "sticker", x: 60, y: 80, size: 64, name: "me", initial: "T" } },
      { op: "item.add", id: "s2", item: { kind: "section", x: 600, y: 0, w: 260, h: 260, title: "Beach" } },
      { op: "item.add", id: "n3", item: note(640, 40, "Hot showers", "s2") },
      { op: "item.add", id: "t", item: { kind: "text", x: 0, y: 400, w: 400, text: "Pick one by Friday" } },
    ] });
    await b.load(sessionId, `${s.url}${w.url}`, { settle: 500 });
    await until("!!window.openRender?.board");
    assert.ok(await tabTo("document.activeElement?.id === 'stage'"));
    const board = await focused();
    assert.deepEqual([board.role, board.name], ["application", "Whiteboard"]);
    assert.match(board.description || "", /^Tab goes from one section or item to the next/);
    await key("Tab");
    assert.match(await heard(/^Section “People”/), /^Section “People”, .*, 1 of 3, holds 2, Return to go in$/);
    await key("Enter");
    assert.match(await heard(/Buddy/), /^Sticky note “Buddy finder”, .*, 1 of 2 in “People”, 1 vote$/);
    await key("Tab");
    assert.match(await heard(/Group chat/), /, 2 of 2 in “People”$/, "the vote sticker is no stop of its own");
    await key("Enter", true);
    assert.match(await heard(/^Section “People”/), /^Section “People”/, "Shift+Return comes back to the section");
    await key("Tab");
    assert.match(await heard(/^Section “Beach”/), /^Section “Beach”, .*, 2 of 3, holds 1, Return to go in$/);
    await key("Tab");
    assert.match(await heard(/Friday/), /^Text “Pick one by Friday”, .*, 3 of 3$/);
    // A section is renamed from its menu (Return goes into it).
    await key("Tab", true);
    await heard(/^Section “Beach”/);
    await key("F10", true);
    assert.ok(await until(`[...document.querySelectorAll(".menu button")].some((e) => e.textContent.trim() === "Rename")`), "Rename in a section's menu");
  } finally { b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
