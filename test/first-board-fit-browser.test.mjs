// An empty design open on the screen that an agent fills: the view opens on its first board, the way the page opens on
// a design that has boards, not on the spot where the empty page sat (where only the board's corner showed). A view
// moved by hand first stays where it was put. In a real Chrome.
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

test("an agent's first board on an empty design is shown whole; a view moved by hand stays", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-first-board-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const page = `<!doctype html><html><head><script src="./support.js"></script></head><body><h1>Crumb</h1></body></html>`;
    const W = 1280, H = 800;
    const { sessionId } = await b.page(W, H);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const boardBox = `(() => { const e = document.querySelector(".board"); if (!e) return null; const r = e.getBoundingClientRect(), st = document.querySelector("#stage").getBoundingClientRect(); return { l: r.left - st.left, t: r.top - st.top, r: r.right, b: r.bottom }; })()`;
    const open = async (moved) => {
      const a = await post("/api/artifacts", { type: "design", title: "Empty" });
      await b.load(sessionId, `${s.url}${a.url}`, { settle: 500 });
      for (let i = 0; i < 100 && !(await run("!!window.openRender?.setView && !document.querySelector('#empty')?.hidden")); i++) await wait(100);
      if (moved) await run("window.openRender.setView(1, 40, 90)");
      await post(`/api/artifacts/${a.id}/canvas/ops`, { ops: [{ op: "board.add", file: "Home.dc.html", entry: { x: 0, y: 0, w: 1280, h: 720, title: "Home" }, html: page }] });
      let box = null;
      for (let i = 0; i < 100 && !(box = await run(boardBox)); i++) await wait(100);
      await wait(400);
      return run(boardBox);
    };
    const whole = await open(false);
    assert.ok(whole, "the board came in");
    assert.ok(whole.l >= 0 && whole.t >= 0 && whole.r <= W && whole.b <= H, "the whole board is on the screen: " + JSON.stringify(whole));
    const moved = await open(true);
    assert.ok(Math.abs(moved.l - 40) < 1 && Math.abs(moved.t - 90) < 1, "the view moved by hand stays where it was put: " + JSON.stringify(moved));
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
