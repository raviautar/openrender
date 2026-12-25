// A whiteboard opened on a phone (viewer/whiteboard.js fit, open): 390 wide by touch, it opens with everything in view,
// nothing cut off at the right; only a board too big to read anything of whole (under 25%) opens on its first section
// (the top row, leftmost), that section whole. With the arrow tool in hand no bar lies over
// the notes. Needs Chrome (skipped without it), OPENRENDER_TEST_BROWSER=0 skips it too.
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
const sticky = (id, x, y, text) => ({ op: "item.add", id, item: { kind: "sticky", x, y, w: 160, h: 160, text } });
const section = (id, x, y, w, h, title) => ({ op: "item.add", id, item: { kind: "section", x, y, w, h, title } });

test("a whiteboard on a phone opens whole; one too big to read whole opens on its first section", { skip, timeout: 180000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-wb-phone-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  try {
    const { sessionId: S } = await b.page(390, 844);
    await b.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, S);
    await b.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }, S);
    const run = async (e) => (await b.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const open = async (id) => { await b.load(S, `${s.url}/a/${id}`, { settle: 1500 }); await wait(800); return run("window.openRender.view"); };
    const onScreen = (v, x, y, w, h) => x * v.z + v.tx >= -1 && (x + w) * v.z + v.tx <= 391 && y * v.z + v.ty >= -1 && (y + h) * v.z + v.ty <= 845;

    // about 1,000 wide: whole, at the zoom that fits it
    const small = await call("/api/artifacts", { type: "whiteboard", title: "Plan" });
    await call(`/api/artifacts/${small.id}/board/ops`, { ops: [section("s1", 0, 0, 440, 300, "Now"), sticky("a", 40, 80, "Order seeds"), section("s2", 520, 0, 440, 300, "Later"), sticky("b", 560, 80, "Fix the gate"), sticky("c", 820, 360, "Ask the bees")] });
    let v = await open(small.id);
    assert.ok(v.z > 0.25 && v.z < 0.5, `fits: ${JSON.stringify(v)}`);
    for (const [x, y, w, h] of [[0, 0, 440, 300], [520, 0, 440, 300], [820, 360, 160, 160]]) assert.ok(onScreen(v, x, y, w, h), `in view: ${x},${y} at ${JSON.stringify(v)}`);

    // 4,000 wide: under 25% whole, so its first section (top row, leftmost), whole
    const big = await call("/api/artifacts", { type: "whiteboard", title: "Year" });
    await call(`/api/artifacts/${big.id}/board/ops`, { ops: [section("q2", 1400, 0, 1200, 900, "Spring"), section("q1", 0, 40, 1200, 900, "Winter"), section("q3", 2800, 0, 1200, 900, "Summer"), section("q4", 0, 1100, 1200, 900, "Autumn"), sticky("w", 60, 140, "Plan beds")] });
    v = await open(big.id);
    assert.ok(onScreen(v, 0, 40, 1200, 900), `Winter whole: ${JSON.stringify(v)}`);
    assert.ok(!onScreen(v, 1400, 0, 1200, 900), "not Spring too");
    assert.ok(v.z > 0.25, `readable: ${v.z}`);

    // the arrow tool in hand: the bar of the note picked before is out of the way, so an arrow starts on the note under it
    const two = await call("/api/artifacts", { type: "whiteboard", title: "Steps" });
    await call(`/api/artifacts/${two.id}/board/ops`, { ops: [sticky("up", 0, 0, "Weed the path"), sticky("low", 120, 190, "Plant the beans")] });
    await open(two.id);
    const at = (words, x = 0.5, y = 0.5) => run(`(() => { const r = [...document.querySelectorAll(".wb-sticky")].find((n) => n.textContent.includes("${words}")).getBoundingClientRect(); return [r.left + r.width * ${x}, r.top + r.height * ${y}]; })()`);
    const touch = (type, pts) => b.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y]) => ({ x, y })) }, S);
    const tap = async (p) => { await touch("touchStart", [p]); await wait(50); await touch("touchEnd", []); await wait(400); };
    const press = async (sel) => { const p = await run(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`); await tap(p); };
    await tap(await at("Plant"));
    const bar = `(() => { const r = document.querySelector("#float-bar")?.getBoundingClientRect(); return r?.width ? [r.left, r.top, r.right, r.bottom] : null; })()`, over = await run(bar);
    assert.ok(over, "the note's bar");
    if (!await run(`!!document.querySelector('.toolbar [data-tool="connector"]')?.offsetWidth`)) await press('.toolbar [aria-label="Add"]');
    await press('.toolbar [data-tool="connector"]');
    assert.equal(await run(bar), null, "no bar while an arrow is about to be drawn");
    const from = await at("Weed", 0.5, 0.8), to = await at("Plant");
    await touch("touchStart", [from]);
    for (let i = 1; i <= 8; i++) { await touch("touchMove", [[from[0] + ((to[0] - from[0]) * i) / 8, from[1] + ((to[1] - from[1]) * i) / 8]]); await wait(20); }
    await touch("touchEnd", []);
    let arrow;
    for (let i = 0; i < 60 && !arrow; i++) { await wait(50); const j = await (await fetch(`${s.url}/api/artifacts/${two.id}/board`)).json(); arrow = Object.values((j.board || j).items).find((x) => x.kind === "connector"); }
    assert.deepEqual([arrow?.from?.item, arrow?.to?.item], ["up", "low"], "an arrow from the one to the other");
  } finally {
    b.close();
    await s.stop();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
