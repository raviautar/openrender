// What an agent makes out of his view is said on its card, with one press to go there; the view never moves by itself.
// What it makes in view gets no such button.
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
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const page = (body) => `<!doctype html><html><head><meta charset="utf-8"><script src="./support.js"></script></head><body style="margin:0"><x-dc>${body}</x-dc></body></html>`;
const AGENT = { "x-openrender-session": "away-agent-1", "x-openrender-agent": "Claude" };

test("a board an agent adds far off is said with Go there, which takes him to it; one in view is not", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-agent-away-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  try {
    const post = async (p, body, headers = {}) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) })).json();
    const d = await post("/api/artifacts", { type: "design", title: "Away" });
    const ops = `/api/artifacts/${d.id}/canvas/ops`;
    await post(ops, { ops: [{ op: "board.add", file: "a.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "Home" }, html: page("<p>Home</p>") }] });
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const until = async (fn, what, ms = 10000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error(`waited too long: ${what}`); await wait(100); } };
    await b.load(S, `${s.url}/a/${d.id}`, { settle: 1500 });
    await run("window.openRender.setView(0.5, 100, 60)");
    await wait(600);
    const view = () => run("JSON.stringify([window.openRender.view.z, Math.round(window.openRender.view.tx), Math.round(window.openRender.view.ty)])");
    const v0 = await view();
    const card = () => run(`(() => { const c = document.querySelector(".al-card"); return c && !c.hidden ? c.textContent : ""; })()`);

    // far off: 6000 px to the right
    await post(ops, { ops: [{ op: "board.add", file: "far.dc.html", entry: { x: 6000, y: 0, w: 390, h: 844, title: "Far" }, html: page("<p>Far</p>") }], client: "mcp", as: "agent", name: "Claude" }, AGENT);
    await until(async () => /Not in view/.test(await card()) && /Go there/.test(await card()), "the card says it is out of view").catch(async (e) => { throw new Error(`${e.message}: card "${await card()}", places ${JSON.stringify((await (await fetch(`${s.url}/api/artifacts/${d.id}/agent`)).json()).changes?.[0]?.places)}`); });
    await wait(800);
    assert.equal(await view(), v0, "the view stayed");
    await run(`document.querySelector('.al-card [data-al="go"]').click()`);
    await until(async () => { const v = await run("window.openRender.view"); const x = (640 - v.tx) / v.z; return x > 5800 && x < 6600; }, "taken to it");
    await until(async () => !/Go there/.test(await card()), "in view now: no Go there");

    // in view: no Go there
    await run(`document.querySelector('.al-card [data-al="close"]')?.click()`);
    await run("window.openRender.setView(0.5, 100, 60)");
    await wait(600);
    await post(ops, { ops: [{ op: "board.add", file: "near.dc.html", entry: { x: 470, y: 0, w: 390, h: 844, title: "Near" }, html: page("<p>Near</p>") }], client: "mcp", as: "agent", name: "Claude" }, { ...AGENT, "x-openrender-session": "away-agent-2" });
    await until(async () => /1 artboard added/.test(await card()), "the card for the board in view");
    assert.doesNotMatch(await card(), /Not in view|Go there/);
  } finally {
    b.close();
    await s.stop();
    await wait(500);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
