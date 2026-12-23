// The panel on an artboard whose script threw (viewer/broken.js) sits above the design's bottom tool bar, however far
// the artboard runs down past it, so its buttons are never under the bar. In a real Chrome.
// Needs Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0 skips it too.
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

test("a broken artboard's panel and its buttons stay above the bottom tool bar", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-broken-panel-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const a = await post("/api/artifacts", { type: "design", title: "Broken" });
    await post(`/api/artifacts/${a.id}/canvas/ops`, { ops: [{ op: "board.add", file: "Tall.dc.html", entry: { x: 0, y: 0, w: 390, h: 1600, title: "Tall" }, html: "<!doctype html><html><head><script src=\"./support.js\"></script></head><body><h1>Tall</h1><script>throw new Error('Boom')</script></body></html>" }] });
    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    await b.load(sessionId, `${s.url}${a.url}`, { settle: 500 });
    // At 100 %, the artboard from the top of the window to far below its bottom edge.
    for (let i = 0; i < 100 && !(await run("!!window.openRender?.setView && !!document.querySelector('#toolbar')")); i++) await wait(100);
    await run("window.openRender.setView(1, 400, 20)");
    let r = null;
    for (let i = 0; i < 100; i++) {
      r = await run(`(() => { const p = document.querySelector(".broken:not([hidden]) .bk-box"), t = document.querySelector("#toolbar").getBoundingClientRect(); if (!p) return null; const q = p.getBoundingClientRect(), btn = [...p.querySelectorAll("button")].at(-1)?.getBoundingClientRect(); return { panel: q.bottom, button: btn?.bottom, bar: t.top, w: q.width }; })()`);
      if (r?.w > 0) break;
      await wait(100);
    }
    assert.ok(r?.w > 0, "the panel shows " + JSON.stringify(await run(`({ frames: document.querySelectorAll("#world iframe").length, broken: document.querySelectorAll(".broken").length, hidden: [...document.querySelectorAll(".broken")].map((e) => e.hidden), html: document.querySelector(".broken")?.outerHTML?.slice(0, 200) })`)));
    assert.ok(r.panel <= r.bar, `the panel ends (${Math.round(r.panel)}) above the tool bar (${Math.round(r.bar)})`);
    assert.ok(r.button <= r.bar, "its buttons too");
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
