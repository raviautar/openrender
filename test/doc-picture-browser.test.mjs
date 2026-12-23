// Pictures in a doc, in a real Chrome: a click picks one (Backspace takes it out, the arrows reach each of two one above
// the other), a letter typed on it starts a line under it instead of joining the paragraph after it, a right click opens
// its menu with Comment, a caption and Replace, and ⌥⌘M puts a comment on it. Needs Chrome (skipped without it);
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
const MOD = process.platform === "darwin" ? 4 : 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ICONS = path.join(import.meta.dirname, "..", "viewer", "icons");
const MD = "# Route\n\nThe ride starts at the station.\n\n![The route](assets/route.png)\n\n![The hill](assets/hill.png)\n\nAfter the hill we stop for lunch.\n";

test("a picture is picked by a click, reached by the arrows, typed under, captioned and commented on", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-doc-pic-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  try {
    const call = async (p, body, method = body ? "POST" : "GET") => (await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
    const a = await call("/api/artifacts", { type: "doc", title: "Route" }), base = `/api/artifacts/${a.id}/doc`;
    for (const [n, f] of [["route.png", "doc-512.png"], ["hill.png", "sheet-512.png"]]) await fetch(`${s.url}/api/artifacts/${a.id}/files/assets/${n}`, { method: "PUT", body: fs.readFileSync(path.join(ICONS, f)) });
    await call(`${base}/tabs/t1`, { markdown: MD }, "PUT");
    const { sessionId } = await b.page(1280, 900);
    await b.send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__errs=[];addEventListener('error',e=>__errs.push(String(e.message)))" }, sessionId);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const until = async (expression, what) => { for (let i = 0; i < 160; i++) { if (await run(expression)) return; await sleep(50); } throw new Error(`waited for ${what}`); };
    const mouse = async (x, y, button = "left") => { for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x, y, button, clickCount: type === "mouseMoved" ? 0 : 1 }, sessionId); await sleep(120); };
    const key = async (k, code, vk, modifiers = 0, text) => {
      await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers, ...(text ? { text, unmodifiedText: text } : {}) }, sessionId);
      await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, modifiers }, sessionId);
      await sleep(80);
    };
    const type = async (w) => { for (const c of w) await key(c, c === " " ? "Space" : `Key${c.toUpperCase()}`, c.toUpperCase().charCodeAt(0), 0, c); };
    const up = () => key("ArrowUp", "ArrowUp", 38), down = () => key("ArrowDown", "ArrowDown", 40);
    const pic = (alt) => run(`(() => { const i = [...document.querySelectorAll('.doc-editor .blk[data-type=image] img')].find((x) => x.alt === ${JSON.stringify(alt)}); i.scrollIntoView({ block: 'center' }); const r = i.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    const picked = () => run("document.querySelector('.doc-editor .blk.picked img')?.alt || null");
    const md = async () => (await call(`${base}/tabs/t1`)).markdown;
    const saved = async (re, what) => { for (let i = 0; i < 60; i++) { if (re.test(await md())) return; await sleep(100); } assert.match(await md(), re, what); };

    await b.load(sessionId, `${s.url}/a/${a.id}`, { settle: 0 });
    await until("[...document.querySelectorAll('.doc-editor .blk[data-type=image] img')].filter((i) => i.complete && i.naturalWidth).length === 2", "the pictures");

    // A click picks it; Backspace takes out the picture and nothing else; Undo brings it back.
    let p = await pic("The route"); await mouse(p.x, p.y);
    assert.equal(await picked(), "The route", "a click picks the picture");
    await key("Backspace", "Backspace", 8);
    await until("![...document.querySelectorAll('.doc-editor img')].some((i) => i.alt === 'The route')", "the picture to go");
    assert.ok(await run("[...document.querySelectorAll('.doc-editor .blk')].some((b) => b.textContent === 'The ride starts at the station.')"), "the words above it are as they were");
    await key("z", "KeyZ", 90, MOD);
    await until("[...document.querySelectorAll('.doc-editor img')].some((i) => i.alt === 'The route')", "Undo to bring it back");

    // The arrows, from the line under both: each picture in turn, both ways.
    const under = await run("(() => { const b = [...document.querySelectorAll('.doc-editor .blk')].find((x) => x.textContent.startsWith('After the hill')); b.scrollIntoView({ block: 'center' }); const r = b.querySelector('.tx').getBoundingClientRect(); return { x: r.x + 2, y: r.y + r.height / 2 }; })()");
    await mouse(under.x, under.y);
    const seen = [];
    for (const k of [up, up, down]) { await k(); seen.push(await picked()); }
    assert.deepEqual(seen, ["The hill", "The route", "The hill"]);

    // A letter typed on a picked picture: a line of its own under it.
    p = await pic("The hill"); await mouse(p.x, p.y);
    await type("Steep");
    await saved(/!\[The hill\]\(assets\/hill\.png\)\n\nSteep\n\nAfter the hill we stop for lunch\./, "a new line under the picture");

    // A right click: its menu; Add a caption puts "Figure 1: " under it with the caret after it.
    p = await pic("The route"); await mouse(p.x, p.y, "right");
    await until("!!document.querySelector('.menu')", "the menu");
    const items = await run("[...document.querySelectorAll('.menu [role=menuitem], .menu button')].map((x) => x.textContent.trim())");
    for (const l of ["Comment", "Add a caption", "Replace the picture…", "Describe the picture", "Delete"]) assert.ok(items.includes(l), `${l} in ${items.join(", ")}`);
    const cap = await run("(() => { const x = [...document.querySelectorAll('.menu [role=menuitem], .menu button')].find((x) => x.textContent.trim() === 'Add a caption'); const r = x.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
    await mouse(cap.x, cap.y);
    await type("The ride");
    await saved(/!\[The route\]\(assets\/route\.png\)\n\nFigure 1: The ride\n\n!\[The hill\]/, "the caption right under the picture");

    // ⌥⌘M on a picked picture: a comment on it, its mark on the picture.
    p = await pic("The hill"); await mouse(p.x, p.y);
    await key("m", "KeyM", 77, 1 | MOD);
    await until("!!document.querySelector('.mcard.draft textarea')", "a new comment");
    await type("Which hill");
    await key("Enter", "Enter", 13, 0, "\r");
    await until("!!document.querySelector('.blk[data-type=image] .art-mark[data-thread]')", "its mark on the picture");
    const t = (await call(`/api/artifacts/${a.id}/comments`)).threads[0];
    assert.deepEqual(t.anchor.art, { type: "image", src: "assets/hill.png" });
    assert.equal(t.anchor.quote, "The hill");
    assert.equal(await run("JSON.stringify(window.__errs)"), "[]");
  } finally {
    b.close();
    await s.stop();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
