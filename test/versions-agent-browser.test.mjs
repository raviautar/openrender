// A designer and an agent on one design (viewer/versions.js, agent-live.js, design.js), from a walk where each of these
// made a designer stop and think: an earlier version opens where it was being looked at, not fitted to the whole page, so going
// between it and the current one shows what differs in place; an agent's change to an artboard's look (its words the
// same) says what in its look changed; and once an earlier version is restored, the agent's card and its Undo go, as
// what they undo isn't there any more. In a real Chrome; needs Chrome (skipped without it), OPENRENDER_TEST_BROWSER=0
// skips it too.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";
import { lookOf } from "../lib/undo-files.mjs";

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;

test("what in an artboard's look changed: whole declarations around the difference", () => {
  assert.deepEqual(lookOf("a{padding:4px;background:var(--coral);color:var(--foam);margin:0}", "a{padding:4px;background:var(--sand);color:var(--ink);margin:0}"),
    { before: "background:var(--coral);color:var(--foam)", after: "background:var(--sand);color:var(--ink)", at: "a" });
  assert.deepEqual(lookOf('<p style="color:red">x</p>', '<p style="color:blue">x</p>'), { before: "color:red", after: "color:blue", at: "p" });
  assert.equal(lookOf("same", "same"), null);
});

test("versions and an agent's change: in place, said, and gone once an earlier version is back", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-versions-agent-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const a = await post("/api/artifacts", { type: "design", title: "Swell" });
    await post(`/api/artifacts/${a.id}/opened`, {});      // (read before: a first read gets no card)
    const screen = (fill) => `<!doctype html><html><head><script src="./support.js"></script><style>a{display:block;padding:12px;background:${fill};color:#fff}</style></head><body><h1>Today</h1><a href="#">See the spot</a></body></html>`;
    await post(`/api/artifacts/${a.id}/canvas/ops`, { ops: [
      { op: "board.add", file: "today.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "Today" }, html: screen("#f2545b") },
      { op: "board.add", file: "spot.dc.html", entry: { x: 3000, y: 2000, w: 390, h: 844, title: "Spot" }, html: screen("#0b4f6c") },
    ] });
    // The agent changes only the button's colour.
    await new Promise((r) => setTimeout(r, 1100));      // (a version of its own)
    await post(`/api/artifacts/${a.id}/canvas/ops`, { ops: [{ op: "board.html", file: "today.dc.html", html: screen("#e8d8b0") }], as: "agent", name: "Claude" });

    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const until = async (expr, ms = 10000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(100)) { const v = await run(expr); if (v) return v; } return run(expr); };
    const menu = async (label) => { await run(`document.querySelector("#more-btn").click()`); await until(`!![...document.querySelectorAll(".menu button")].find((e) => e.textContent.trim().startsWith(${JSON.stringify(label)}))`); await run(`[...document.querySelectorAll(".menu button")].find((e) => e.textContent.trim().startsWith(${JSON.stringify(label)})).click()`); };
    await b.load(sessionId, `${s.url}${a.url}`, { settle: 500 });
    await until("!!window.openRender?.setView");
    await run("window.openRender.setView(1, 40, 80)");          // close on Today; the whole page would be far smaller
    await wait(800);

    // What the agent changed: the words are the same, its look not.
    await until(`!!document.querySelector(".al-card")?.textContent.includes("changed this")`);
    await menu("What agents changed");
    // In words: what it is on, which property, the colours by name (the CSS itself in its tooltip).
    const said = await until(`document.querySelector("dialog.al-look .al-looks")?.innerText`);
    assert.match(said, /A link's background: red\s+light yellow/);
    assert.match(await run(`document.querySelector("dialog.al-look .al-looks").title`), /background:#f2545b → background:#e8d8b0/);
    assert.match(await run(`document.querySelector("dialog.al-look").innerText`), /words are the same/);
    await run(`document.querySelector("dialog.al-look").close()`);

    // The version before the agent's, opened where the design was being looked at.
    await menu("Version history");
    await until(`document.querySelectorAll(".vh-panel .dp-item").length >= 2`);
    await run(`[...document.querySelectorAll(".vh-panel .dp-item")].at(-1).click()`);
    const src = await until(`document.querySelector(".vh-frame")?.getAttribute("src")`);
    assert.match(src, /&view=1,40,80,/, "the version is opened at the view shown");
    const inner = await until(`(() => { const w = document.querySelector(".vh-frame")?.contentWindow; const S = w?.openRender && w.document.querySelector("#world .board"); return S ? w.document.querySelector("#zoom-value, #zoom-button")?.innerText : null; })()`);
    assert.equal(inner?.trim(), "100%", "at the same zoom, not the whole page fitted");

    // Restored: the agent's card and its Undo go.
    assert.ok(await run(`!!document.querySelector(".al-card:not([hidden])")?.textContent.includes("changed this")`), "the card is there before");
    await run(`document.querySelector(".vh-restore").click()`);
    const gone = await until(`!document.querySelector(".al-card:not([hidden])")?.textContent.includes("changed this")`, 8000);
    assert.ok(gone, "no Undo left for a change that isn't there");
  } finally { b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
