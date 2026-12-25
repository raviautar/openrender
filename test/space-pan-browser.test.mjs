// Space held, the hand tool and the middle button pan, in the real page, wherever the drag begins: on a comment's pin, on
// an artboard's name, and after a click on a button. On a button reached by Tab, Space presses it.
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

test("Space, the hand tool and the middle button pan from a comment, a name and after a click on a button", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-space-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const d = await call("/api/artifacts", { type: "design", title: "Ferry" }), at = `/api/artifacts/${d.id}`;
    await call(`${at}/canvas/ops`, { ops: [{ op: "board.add", file: "one.dc.html", entry: { x: 0, y: 0, w: 300, h: 400, title: "one" }, html: "<!doctype html><html><body><p>Boats</p></body></html>" }] });
    const pageId = (await call(`${at}/canvas`)).canvas.pages[0].id;
    await call(`${at}/comments`, { text: "Too tight", anchor: { board: "one.dc.html", x: 100, y: 200 }, page: pageId });
    const w = await call("/api/artifacts", { type: "whiteboard", title: "Ideas" }), wat = `/api/artifacts/${w.id}`;
    await call(`${wat}/board/ops`, { ops: [{ op: "item.add", id: "n1", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "Hot showers", fill: "yellow" } }] });
    await call(`${wat}/comments`, { text: "For whom", anchor: { item: "n1", x: 90, y: 90 } });
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (e) => (await b.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const mouse = (type, [x, y], o = {}) => b.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...o }, S);
    const key = (type, k, code, vk, text) => b.send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, ...(text ? { text } : {}) }, S);
    const space = (down) => key(down ? "keyDown" : "keyUp", " ", "Space", 32, down ? " " : "");
    const press = async (k, code, vk, text) => { await key("keyDown", k, code, vk, text); await key("keyUp", k, code, vk); await wait(60); };
    const spot = (sel) => run(`(() => { const e = ${sel}; if (!e?.getClientRects().length) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    const click = async (p) => { await mouse("mouseMoved", p, { button: "none", buttons: 0 }); await mouse("mousePressed", p); await mouse("mouseReleased", p); await wait(250); };
    const drag = async (p, o = {}) => {
      await mouse("mouseMoved", p, { button: "none", buttons: 0 });
      await mouse("mousePressed", p, o);
      for (let i = 1; i <= 8; i++) { await mouse("mouseMoved", [p[0] - i * 10, p[1] + i * 5], o); await wait(12); }
      await mouse("mouseReleased", [p[0] - 80, p[1] + 40], o.button ? { button: o.button } : {});
      await wait(500);
    };
    const until = async (what, label) => { for (let i = 0; i < 80; i++) { const v = await what(); if (v) return v; await wait(100); } assert.fail(`never: ${label}`); };
    const PIN = `document.querySelector(".pin[data-thread]")`, NAME = `document.querySelector(".board-label")`;
    const view = () => run("(({ tx, ty }) => [tx, ty])(window.openRender.view)");

    for (const [kind, url, base, all] of [["design", d.url, at, "canvas"], ["whiteboard", w.url, wat, "board"]]) {
      await b.load(S, s.url + url, { settle: 1200 });
      await until(() => spot(PIN), "the comment's pin");
      await wait(900);      // (the page's later parts come once it is quiet)
      const things = async () => JSON.stringify([(await call(`${base}/${all}`))[all], (await call(`${base}/comments`)).threads.map((t) => t.anchor)]);
      const was = await things();
      const pans = async (what, fn) => {
        const v = await view();
        await fn();
        const n = await view();
        assert.deepEqual([Math.round(n[0] - v[0]), Math.round(n[1] - v[1])], [-80, 40], `${kind}, ${what}: the view moves`);
        assert.equal(await things(), was, `${kind}, ${what}: nothing on it moves`);
        assert.equal(await run(`!!document.querySelector(".c-card, .menu")`), false, `${kind}, ${what}: nothing opens`);
        await run(`window.openRender.fit()`); await wait(450);
      };
      const held = async (p) => { await space(true); await drag(p); await space(false); };
      await run(`window.openRender.fit()`); await wait(450);
      await pans("Space on a comment", async () => held(await spot(PIN)));
      await pans("the middle button on a comment", async () => drag(await spot(PIN), { button: "middle", buttons: 4 }));
      await pans("the hand tool on a comment", async () => { await press("h", "KeyH", 72, "h"); await drag(await spot(PIN)); await press("v", "KeyV", 86, "v"); });
      const free = kind === "design" ? NAME : `document.querySelector("#stage")`;
      await pans("Space after a click on a comment", async () => { await click(await spot(PIN)); await press("Escape", "Escape", 27); await wait(200); await held(await spot(free)); });
      // the zoom's button, pressed twice: its menu is shut again, and Space doesn't open it
      const ZOOM = `document.querySelector("#zoom-button")`, open = () => run(`!!document.querySelector("#zoom-menu:not([hidden])")`);
      await pans("Space after a click on a button", async () => { await click(await spot(ZOOM)); await click(await spot(ZOOM)); assert.equal(await open(), false); await held(await spot(free)); assert.equal(await open(), false, `${kind}: Space held isn't a press of the button clicked before`); });
      // reached by keys, the button is pressed
      await run(`${ZOOM}.focus()`);
      await press("Tab", "Tab", 9); await run(`${ZOOM}.focus()`);
      await press(" ", "Space", 32, " ");
      assert.equal(await open(), true, `${kind}: Space on a button reached by keys presses it`);
      await press("Escape", "Escape", 27);
    }
  } finally {
    b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
