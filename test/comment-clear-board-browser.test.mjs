// A comment left on an empty spot of a design that an artboard has come over since (an agent drew its answer there,
// viewer/comments.js pointOf): its pin shows just outside that artboard, at its nearest edge, not on it; the spot it was
// left at is kept, and a pin nothing covers stays where it was put. Needs Chrome (skipped without it),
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
const page = (w) => `<!doctype html><html><body style="margin:0"><h1 style="margin:40px">${w}</h1></body></html>`;

test("a comment on a spot an artboard came over since shows beside that artboard, not on it", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-comment-clear-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body, method = body ? "POST" : "GET") => (await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const d = await call("/api/artifacts", { type: "design", title: "Spots" });
    await call(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "a.dc.html", entry: { x: 0, y: 0, w: 400, h: 600, title: "A" }, html: page("A") }] });
    const covered = await call(`/api/artifacts/${d.id}/comments`, { text: "A map here?", anchor: { x: 600, y: 300 }, page: "p1" });
    const free = await call(`/api/artifacts/${d.id}/comments`, { text: "And here a list", anchor: { x: 1300, y: 300 }, page: "p1" });
    // the agent draws its answer on the first spot
    await call(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "map.dc.html", entry: { x: 520, y: 0, w: 400, h: 600, title: "Map" }, html: page("Map") }] });
    const { sessionId: S } = await b.page(1440, 900);
    const run = async (e) => (await b.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }, S)).result?.value;
    await b.load(S, `${s.url}${d.url}`, { settle: 1000 });
    await run(`window.openRender.setView(1, 0, 100)`);
    await wait(800);
    const at = (tid) => run(`(() => { const p = document.querySelector('.pin[data-thread="${tid}"]'); if (!p) return null; const r = p.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; })()`);
    let p = null;
    for (let i = 0; i < 50 && !(p = await at(covered.id)); i++) await wait(100);
    const map = await run(`(() => { const r = document.querySelector('.board[data-file="map.dc.html"]').getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; })()`);
    assert.ok(p.r <= map.l + 1, `the pin is left of Map, its nearest edge: ${JSON.stringify(p)} / ${JSON.stringify(map)}`);
    assert.ok(p.l > map.l - 60, "just beside it");
    const f = await at(free.id);
    assert.ok(f.l <= 1300 && f.r >= 1300 - 30, `a pin nothing covers is where it was put: ${JSON.stringify(f)}`);
    const kept = (await call(`/api/artifacts/${d.id}/comments`)).threads.find((t) => t.id === covered.id).anchor;
    assert.deepEqual([kept.x, kept.y], [600, 300], "the spot it was left at is kept");
  } finally {
    b.close();
    await s.stop();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
