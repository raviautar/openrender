// Snapping on a design's canvas (viewer/snap.js): what is dragged goes to the edges and centres of what is near and to the
// same gap as its neighbours have, with red lines that show it; ⌘ (Ctrl) held, or Layout guides off, it goes where the
// pointer goes. The maths, and a real drag in the page.
// The page needs Chrome (skipped without it), OPENRENDER_TEST_BROWSER=0 skips it too.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";
import { gapOf, snapOf } from "../viewer/snap.js";

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;
const row = (x, w = 100, y = 0) => ({ x, y, w, h: 200 });

test("to edges and centres within reach, the nearest first", () => {
  assert.deepEqual(snapOf(row(98), [row(0, 100, 300)], 6), { dx: 2, dy: 0, guides: [{ x: 100, y0: 0, y1: 500 }] });
  assert.deepEqual([snapOf(row(3), [row(0, 100, 300)], 6).dx, snapOf(row(7), [row(0, 100, 300)], 6).dx], [-3, 0]);
  const { dx, dy } = snapOf(row(27, 50, 4), [row(0)], 6);
  assert.deepEqual([dx, dy], [-2, -4], "a centre on a centre, and level with it");
});

test("to the gap its neighbours have, on either side, and to the middle between two", () => {
  assert.deepEqual(gapOf(row(263), [row(0), row(130)], 6), { d: -3, at: [[100, 130], [230, 260]] });
  assert.equal(gapOf(row(-128), [row(0), row(130)], 6).d, -2, "before them");
  assert.deepEqual(gapOf(row(203, 50), [row(0), row(357)], 6), { d: 0.5, at: [[100, 203.5], [253.5, 357]] });
  assert.equal(gapOf(row(400), [row(0), row(130)], 6), null, "too far off");
  assert.equal(gapOf(row(263, 100, 900), [row(0), row(130)], 6), null, "another row's gaps are not its own");
  const down = (y) => ({ x: 0, y, w: 100, h: 200 });
  assert.equal(gapOf(down(523), [down(0), down(260)], 6, "y").d, -3, "a column the same way");
});

test("an artboard dragged by its name lines up with its neighbours, with the lines; ⌘ held it doesn't", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-snap-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const d = await call("/api/artifacts", { type: "design", title: "Ferry" }), at = `/api/artifacts/${d.id}`;
    const board = (file, x, y) => ({ op: "board.add", file, entry: { x, y, w: 200, h: 300, title: file.split(".")[0] }, html: "<!doctype html><html><body><p>Boats</p></body></html>" });
    await call(`${at}/canvas/ops`, { ops: [board("one.dc.html", 0, 0), board("two.dc.html", 240, 0), board("three.dc.html", 600, 60)] });
    const { sessionId: S } = await b.page(1440, 900);
    const run = async (e) => (await b.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const mac = await run("/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)") ? 4 : 2;
    const mouse = (type, [x, y], modifiers = 0) => b.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, modifiers }, S);
    const place = async (f = "three.dc.html") => { const { x, y } = (await call(`${at}/canvas`)).canvas.boards[f]; return [x, y]; };
    const until = async (what, want, label) => { let got; for (let i = 0; i < 60; i++) { got = await what(); if (want(got)) return got; await wait(100); } assert.fail(`${label}: ${JSON.stringify(got)}`); };
    const lines = () => run(`[...document.querySelectorAll("#overlay .in-snap")].map((e) => [...e.classList].slice(1).join(" ")).sort()`);
    // by its name, dx and dy canvas pixels; what shows just before it is let go
    const drag = async (dx, dy, modifiers = 0) => {
      const p = await run(`(() => { const r = [...document.querySelectorAll(".board-label")].find((l) => l.textContent.includes("three")).getBoundingClientRect(); return [r.left + 30, r.top + r.height / 2]; })()`);
      await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: p[0], y: p[1], button: "none" }, S);
      await mouse("mousePressed", p);
      for (let i = 1; i <= 10; i++) { await mouse("mouseMoved", [p[0] + dx * i / 10, p[1] + dy * i / 10], modifiers); await wait(15); }
      const shown = await lines(), before = await place();
      await mouse("mouseReleased", [p[0] + dx, p[1] + dy], modifiers);
      await until(place, ([x, y]) => x !== before[0] || y !== before[1], "it moved");
      assert.deepEqual(await lines(), [], "let go, the lines are gone");
      return shown;
    };
    await b.load(S, `${s.url}${d.url}`, { settle: 1200 });
    await run("window.openRender.centerOn(500, 200, 1)");
    await wait(900);

    assert.deepEqual(await drag(-116, -57), ["h", "h gap", "h gap"], "a line along the row, and the two equal gaps");
    assert.deepEqual(await place(), [480, 0], "40 px from its neighbour, as the first two are, and level with them");
    await drag(3, 4, mac);
    assert.deepEqual(await place(), [483, 4], "⌘ held: where the pointer went");
    await run(`localStorage.setItem("oa-guides", "off")`);
    await drag(-6, 0);
    assert.deepEqual(await place(), [477, 4], "Layout guides off: the same");
  } finally { b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
