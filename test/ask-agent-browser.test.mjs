// After the first comment on a render while no agent is at work on it, its card says once, quietly, that the agent reads
// comments when asked, with the words to give it and Copy; not on the next comment, and not where an agent just worked.
// In a real Chrome. Needs Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0 skips it too.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;

test("the first comment with no agent around says how the agent gets it, once; not where an agent is at work", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-ask-agent-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  const client = { async call(method, p, body, { raw = false, type } = {}) { const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) }); if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(r.status)), { status: r.status, data: j }); } return raw ? Buffer.from(await r.arrayBuffer()) : r.json(); } };
  const agent = makeTools({ client, link: (p) => p, agent: () => "Builder" });
  const board = { op: "board.add", file: "Home.dc.html", entry: { x: 0, y: 0, w: 800, h: 500, title: "Home" }, html: "<!doctype html><html><head><script src=\"./support.js\"></script></head><body><h1>Spokes</h1></body></html>" };
  try {
    const mine = await post("/api/artifacts", { type: "design", title: "Bike shop poster" });
    await post(`/api/artifacts/${mine.id}/canvas/ops`, { ops: [board] });
    const theirs = JSON.parse(await agent.call("create_artifact", { type: "design", title: "Agent's poster" }));
    await agent.call("design_ops", { id: theirs.id, ops: [{ op: "board.add", name: "Home", html: "<h1>Spokes</h1>", w: 800, h: 500 }] });
    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const comment = async (id, words, x, y) => {
      // A comment as the page makes one: the Comment tool, a click on the board, the words, Enter.
      await run(`[...document.querySelectorAll("button")].find((e) => /^\\s*Comment\\s*$/.test(e.getAttribute("aria-label") || "") && e.offsetParent).click()`);
      await wait(300);
      for (const t of ["mouseMoved", "mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type: t, x, y, button: "left", clickCount: 1 }, sessionId);
      for (let i = 0; i < 30 && !(await run(`!!document.querySelector(".c-composer textarea")`)); i++) await wait(100);
      for (const ch of words) await b.send("Input.dispatchKeyEvent", { type: "char", text: ch }, sessionId);
      for (const type of ["rawKeyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }, sessionId);
      for (let i = 0; i < 30 && (await run(`!!document.querySelector(".c-composer")`)); i++) await wait(100);
      await wait(800);
      return run(`document.querySelector(".c-thread .c-ask")?.textContent || ""`);
    };
    await b.load(sessionId, `${s.url}/a/${mine.id}`, { settle: 1200 });
    const said = await comment(mine.id, "Bigger logo, please.", 640, 420);
    assert.equal(said, "Your agent reads comments when you ask it to. Tell it: Answer my comments on ‘Bike shop poster’ in OpenRender.");
    await run(`document.querySelector(".c-thread .c-close").click()`);
    assert.equal(await comment(mine.id, "And a darker red.", 800, 300), "", "once per render");
    await b.load(sessionId, `${s.url}/a/${theirs.id}`, { settle: 1200 });
    assert.equal(await comment(theirs.id, "Looks good.", 640, 420), "", "an agent is at work on it");
    assert.equal(await run(`!!document.querySelector(".c-thread")`), false, "its card closes as before");
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
