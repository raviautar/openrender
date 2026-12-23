// A phone: Comment is also in the bar at the bottom, within reach of the thumb, and stays on for comment after comment
// until it is tapped again; a laptop has no second button. In a real Chrome with touch.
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

test("six comments in a row on a phone: Comment stays on, at the thumb, until tapped again", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-thumb-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  try {
    const d = await post("/api/artifacts", { type: "design", title: "Bike shop poster" });
    await post(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "Home.dc.html", entry: { x: 0, y: 0, w: 390, h: 800, title: "Home" }, html: "<!doctype html><html><body><h1>Spokes</h1></body></html>" }] });
    const { sessionId: S } = await b.page(390, 844, 2);
    await b.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, S);
    await b.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }, S);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const until = async (expr, what) => { for (let i = 0; i < 60; i++) { if (await run(expr)) return; await wait(100); } assert.fail(what); };
    const tap = async ([x, y]) => { await b.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }, S); await wait(30); await b.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }, S); };
    const at = (sel) => run(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e || !e.offsetParent) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    await b.load(S, `${s.url}/a/${d.id}`, { settle: 1200 });
    await run(`localStorage.setItem("oa-asked-agent:${d.id}", "1")`);
    const thumb = await at(".c-thumb");
    assert.ok(thumb, "Comment is in the bottom bar");
    assert.ok(thumb[1] > 844 * 0.8, `within reach of the thumb (at ${Math.round(thumb[1])} of 844)`);
    await tap(thumb);
    for (let i = 0; i < 6; i++) {
      await tap([75 + (i % 3) * 120, 260 + Math.floor(i / 3) * 140]);
      await until(`!!document.querySelector(".c-composer textarea")`, `box ${i + 1} opens`);
      await run(`document.querySelector(".c-composer textarea").focus()`);
      await b.send("Input.insertText", { text: `Comment ${i + 1}` }, S);
      await tap(await at(".c-composer .c-send"));
      await until(`!document.querySelector(".c-composer")`, `comment ${i + 1} posts`);
      assert.equal(await run(`document.querySelector(".c-thumb").getAttribute("aria-pressed")`), "true", `on after comment ${i + 1}`);
    }
    await until(`document.querySelectorAll(".pin:not(.draft)").length === 6`, "six pins");
    assert.equal((await (await fetch(`${s.url}/api/artifacts/${d.id}/comments`)).json()).threads.length, 6);
    await tap(thumb);
    assert.equal(await run(`document.querySelector("#comments-btn").getAttribute("aria-pressed")`), "false", "tapped again: off");
    await b.send("Emulation.setTouchEmulationEnabled", { enabled: false }, S);
    await b.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, S);
    await b.load(S, `${s.url}/a/${d.id}`, { settle: 1200 });
    assert.equal(await at(".c-thumb"), null, "a laptop: Comment at the top only");
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
