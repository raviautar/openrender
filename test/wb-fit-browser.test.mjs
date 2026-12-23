// A whiteboard of many stickies opens without laying the page out once per sticky: their words are fitted together, a
// step down at a time (viewer/wb-draw.js fitAll), and end at the same sizes as one by one. In a real Chrome, whose
// layouts are counted (Performance.getMetrics LayoutCount). Needs Chrome (skipped without it), OPENRENDER_TEST_BROWSER=0
// skips it too.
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

test("600 stickies open with a few layouts, short words at 16 px and long ones smaller, down to 10", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-wb-fit-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const call = async (p, body, method = body ? "POST" : "GET") => (await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
    const board = await call("/api/artifacts", { type: "whiteboard", title: "Many stickies" });
    const long = "Bring the tent, two stoves, the long rope and enough water for everyone on the second day of the walk";
    const mid = `${long} ${long}`, longest = `${mid} ${mid}`;
    const words = (k) => (k % 3 === 0 ? "Snacks" : k % 3 === 1 ? mid : longest);
    const ops = Array.from({ length: 600 }, (_, k) => ({ op: "item.add", id: `s${k}`, item: { kind: "sticky", x: (k % 30) * 220, y: Math.floor(k / 30) * 220, w: 180, h: 180, text: words(k), fill: "yellow" } }));
    const r = await call(`/api/artifacts/${board.id}/board/ops`, { ops });
    assert.ok(!r.error, JSON.stringify(r));
    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    await b.send("Performance.enable", {}, sessionId);
    const layouts = async () => (await b.send("Performance.getMetrics", {}, sessionId)).metrics.find((m) => m.name === "LayoutCount").value;
    const before = await layouts();
    await b.load(sessionId, `${s.url}${board.url}`, { settle: 0 });
    for (let i = 0; i < 100 && !(await run(`document.querySelectorAll(".wb-sticky").length === 600 && !document.body.classList.contains("opening")`)); i++) await wait(100);
    await wait(1500);
    const n = (await layouts()) - before;
    // One sticky at a time this was a layout each: 600 and more.
    assert.ok(n < 60, `${n} layouts to open 600 stickies`);
    const sizes = await run(`[...document.querySelectorAll(".wb-sticky .wb-txt")].map((t) => [t.textContent.length, parseFloat(t.style.fontSize), t.scrollHeight <= t.clientHeight + 1])`);
    assert.equal(sizes.length, 600);
    const of = (len) => [...new Set(sizes.filter((x) => x[0] === len).map((x) => x[1]))];
    assert.deepEqual(of("Snacks".length), [16], "short words stay at 16 px");
    const [m] = of(mid.length), [small] = of(longest.length);
    assert.ok(m < 16 && m >= 10, `longer words smaller: ${m}`);
    assert.ok(small < m && small >= 10, `the longest smaller still: ${small}`);
    assert.ok(sizes.filter((x) => x[1] > 10).every((x) => x[2]), "every sticky above the smallest size fits its words");
    // The same as fitting one alone, by the editor's own fitText.
    const alone = await run(`(async () => { const { fitText } = await import("/viewer/wb-draw.js"); const t = document.querySelectorAll(".wb-sticky .wb-txt")[1]; const was = t.style.fontSize; t.style.fontSize = ""; fitText(t); return [was, t.style.fontSize]; })()`);
    assert.equal(alone[1], alone[0]);
  } finally {
    b.close();
    await wait(800);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    await s.stop();
  }
});
