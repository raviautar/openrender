// A design and a whiteboard in a real Chrome: every main button of their bars is clicked once with the mouse, each on
// a fresh page, and each must do something on the page (open a menu, a panel, a dialog, pick a tool) without an error.
// A button that throws or does nothing fails here (as test/doc-buttons-browser.test.mjs does for docs). Buttons that
// open the computer's file picker are left out: a headless browser shows none. Needs Chrome (skipped without it);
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

const BAR = [
  ["#more-btn", "the title menu"], ["#new-btn", "New"], ["#chat-btn", "Chat"], ["#jump-btn", "Search"], ["#title-btn", "Rename"],
  ["#page-button", "Pages"], ["#panel-btn", "the side panel"], ["#comments-btn", "Comment"], ["#comments-more", "Comment options"],
  ["#share-btn", "Share"], ["#zoom-button", "Zoom"], ['[data-tool="hand"]', "Hand"], ['[data-tool="text"]', "Text"],
  ['[data-tool="sticky"]', "Sticky note"], ['[data-tool="shape"]', "Rectangle"], [".toolbar .ask", "Ask agent"],
];
const DESIGN = [...BAR, ["#play-btn", "Play"], ["#play-more", "Play options"], ['[data-tool="artboard"]', "Artboard"], ['[data-tool="pen"]', "Pen"], [".toolbar .shape-more", "Shapes"]];
const BOARD = [...BAR, ["#timer-btn", "Timer"], ['[data-tool="section"]', "Section"], ['[data-tool="draw"]', "Draw"], ['[data-tool="connector"]', "Connector"], ['[data-tool="sticker"]', "Stickers"]];

// In the page before its own scripts: errors are kept, and every change to the page after `window.__arm()` is counted.
const WATCH = `window.__errs = []; window.__muts = 0;
addEventListener("error", (e) => window.__errs.push(String(e.message || e.error)));
addEventListener("unhandledrejection", (e) => window.__errs.push(String(e.reason && e.reason.message || e.reason)));
window.__arm = () => { window.__muts = 0; new MutationObserver((l) => { window.__muts += l.length; }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }); };`;

async function clickEach(type, setup, ready, buttons) {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-canvas-buttons-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  try {
    const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const a = await post("/api/artifacts", { type, title: "Buttons" });
    await setup(a.id, post);
    const failed = [];
    for (const [sel, name] of buttons) {
      const { sessionId, targetId } = await b.page(1280, 860);
      await b.send("Page.addScriptToEvaluateOnNewDocument", { source: WATCH }, sessionId);
      const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
      await b.load(sessionId, `${s.url}/a/${a.id}`, { settle: 0 });
      const where = `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!document.querySelector(${JSON.stringify(ready)}) || !e || !e.offsetParent) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`;
      let box = null;
      for (let i = 0; i < 100 && !box; i++) { box = await run(where); if (!box) await new Promise((r) => setTimeout(r, 50)); }
      if (!box) { failed.push(`${name}: not on the page`); await b.send("Target.closeTarget", { targetId }).catch(() => {}); continue; }
      await new Promise((r) => setTimeout(r, 250));          // the page's own first paints settle
      box = await run(where);
      await run("window.__arm()");
      for (const t of ["mouseMoved", "mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type: t, x: box.x, y: box.y, button: "left", clickCount: t === "mouseMoved" ? 0 : 1 }, sessionId);
      for (let i = 0; i < 20 && !(await run("window.__muts")); i++) await new Promise((r) => setTimeout(r, 50));
      // (The title menu fills in a moment after it opens: what Export offers is read first.)
      if (sel === "#more-btn") for (let i = 0; i < 30 && (await run("document.querySelectorAll('.menu button, .menu [role=menuitem]').length")) < 5; i++) await new Promise((r) => setTimeout(r, 50));
      const after = await run("({ muts: window.__muts, errs: window.__errs, items: document.querySelectorAll('.menu button, .menu [role=menuitem]').length })");
      if (after.errs.length) failed.push(`${name}: ${after.errs.join("; ")}`);
      else if (!after.muts) failed.push(`${name}: nothing happened`);
      else if (sel === "#more-btn" && after.items < 5) failed.push(`${name}: the menu has ${after.items} items`);
      await b.send("Target.closeTarget", { targetId }).catch(() => {});
    }
    assert.deepEqual(failed, []);
  } finally {
    b.close();
    await s.stop();
    setTimeout(() => fs.rm(dir, { recursive: true, force: true }, () => {}), 800).unref();
  }
}

test("every main button of a design does something when clicked, and nothing throws", { skip, timeout: 120000 }, () => clickEach("design", async (id, post) => {
  await post(`/api/artifacts/${id}/canvas/ops`, { ops: [
    { op: "board.add", file: "Home.dc.html", entry: { x: 0, y: 0, w: 390, h: 600, title: "Home" }, html: "<!doctype html><h1>Home</h1><a href=\"Next.dc.html\">Next</a>" },
    { op: "board.add", file: "Next.dc.html", entry: { x: 500, y: 0, w: 390, h: 600, title: "Next" }, html: "<!doctype html><h1>Next</h1>" },
    { op: "note.add", id: "s1", note: { x: 0, y: 700, w: 240, text: "A sticky" } },
  ] });
  await post(`/api/artifacts/${id}/comments`, { text: "Why?", anchor: { board: "Home.dc.html", x: 40, y: 40 } });
}, ".board", DESIGN));

test("every main button of a whiteboard does something when clicked, and nothing throws", { skip, timeout: 120000 }, () => clickEach("whiteboard", async (id, post) => {
  await post(`/api/artifacts/${id}/board/ops`, { ops: [
    { op: "item.add", id: "s1", item: { kind: "sticky", x: 0, y: 0, w: 200, h: 200, text: "An idea" } },
    { op: "item.add", id: "s2", item: { kind: "shape", shape: "rect", x: 300, y: 0, w: 200, h: 120, text: "A step" } },
    { op: "item.add", id: "c1", item: { kind: "connector", from: { item: "s1" }, to: { item: "s2" } } },
  ] });
  await post(`/api/artifacts/${id}/comments`, { text: "Why?", anchor: { item: "s1", x: 20, y: 20 } });
}, ".wb-item", BOARD));
