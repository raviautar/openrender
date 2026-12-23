// Home with many renders lays out only the cards in view (viewer/home.css, content-visibility on #results' cards and
// rows), so a change to the list doesn't lay out a thousand of them; a card's focused link keeps its whole ring. In a
// real Chrome. Needs Chrome (skipped without it), OPENRENDER_TEST_BROWSER=0 skips it too.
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

test("home with 150 renders: cards far below are skipped until they come near, in the grid and the list; a focused card keeps its ring", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-home-many-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    for (let i = 0; i < 150; i++) await fetch(`${s.url}/api/artifacts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: ["doc", "whiteboard", "sheet"][i % 3], title: `Plan ${i + 1}` }) });
    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    await b.load(sessionId, `${s.url}/`, { settle: 0 });
    for (let i = 0; i < 100 && (await run(`document.querySelectorAll("#results > .card").length`)) < 150; i++) await wait(100);
    await wait(500);
    const seen = (sel) => run(`(() => { const all = document.querySelectorAll(${JSON.stringify(sel)}); return [all[0], all[all.length - 1]].map((e) => e.querySelector("a").checkVisibility({ contentVisibilityAuto: true })); })()`);
    assert.deepEqual(await seen("#results > .card"), [true, false], "the first card is laid out, the last one not yet");
    await run(`(() => { const all = document.querySelectorAll("#results > .card"); all[all.length - 1].scrollIntoView(); })()`);
    await wait(300);
    assert.deepEqual(await seen("#results > .card"), [false, true], "scrolled down: the other way round");
    await run("scrollTo(0, 0)");
    // The ring of a focused link (--focus: its widest shadow) is drawn outside the card: the card lets that much show.
    const ring = await run(`(() => { const a = document.querySelector("#results > .card .card-link"); a.focus({ focusVisible: true }); const shadow = getComputedStyle(a).boxShadow; const spread = Math.max(...[...shadow.matchAll(/(-?[\\d.]+)px\\s*(?:,|$)/g)].map((m) => +m[1])); return { spread, margin: parseFloat(getComputedStyle(a.closest(".card")).overflowClipMargin) || 0, shadow }; })()`);
    assert.ok(ring.spread > 0, `a ring is drawn: ${ring.shadow}`);
    assert.ok(ring.margin >= ring.spread, `the card shows ${ring.margin} px around it for a ${ring.spread} px ring`);
    // The list view the same.
    await run(`document.querySelector("#btn-view").click()`);
    await wait(300);
    assert.ok((await run(`document.querySelectorAll("#results > .row[data-id]").length`)) >= 150);
    assert.deepEqual(await seen("#results > .row[data-id]"), [true, false], "rows too");
  } finally {
    b.close();
    await wait(800);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    await s.stop();
  }
});
