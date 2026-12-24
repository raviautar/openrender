// An open design on the hosted site shows an agent's change to a board within a few seconds (viewer/design.js
// refreshIfChanged, boardsWritten). The page is told it is hosted (/api/info) and its events answer hello and close, as
// the hosted site's do (site/lib/supabase/host.mjs), so it reads again on each reconnect. A board's file written (write_file
// and edit_file put it) moves the render's time and not the canvas: the board is drawn again all the same, as is one
// written by design_ops board.html; nothing more is asked of the server while nothing changes. Needs Chrome.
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
const page = (words) => `<!doctype html><html><body style="margin:0"><h1 style="margin:40px">${words}</h1></body></html>`;
const AGENT = { "x-openrender-session": "hosted-written-1", "x-openrender-agent": "Claude" };

test("hosted: an agent's write to an open board is drawn within seconds, without asking more while nothing happens", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-hosted-written-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  try {
    const api = async (method, p, body, head = {}) => (await fetch(s.url + p, { method, headers: { "content-type": "application/json", ...head }, body: body == null ? undefined : JSON.stringify(body) })).json();
    const d = await api("POST", "/api/artifacts", { type: "design", title: "Hosted" });
    await api("POST", `/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "w.dc.html", entry: { x: 0, y: 0, w: 390, h: 400, title: "W" }, html: page("First words") }] });
    const { sessionId: S } = await b.page(1440, 900);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const until = async (expr, what, ms = 12000) => { const t = Date.now(); for (;;) { const v = await run(expr); if (v) return v; if (Date.now() - t > ms) throw new Error(`waited too long: ${what} (${await run(shown)})`); await wait(150); } };
    // the hosted site, as the page sees it
    await b.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/info*", requestStage: "Response" }, { urlPattern: "*/api/events*", requestStage: "Request" }] }, S);
    b.on(async (m) => {
      if (m.method !== "Fetch.requestPaused" || m.sessionId !== S) return;
      const { requestId, request } = m.params;
      if (request.url.includes("/api/events")) return b.send("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "text/event-stream" }, { name: "cache-control", value: "no-store" }], body: Buffer.from("retry: 1500\nevent: hello\ndata: {}\n\n").toString("base64") }, S).catch(() => {});
      const body = await b.send("Fetch.getResponseBody", { requestId }, S).catch(() => null);
      let info = {}; try { info = JSON.parse(body.base64Encoded ? Buffer.from(body.body, "base64").toString() : body.body); } catch {}
      b.send("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "application/json" }], body: Buffer.from(JSON.stringify({ ...info, hosted: true })).toString("base64") }, S).catch(() => {});
    });
    const asked = [];
    await b.send("Network.enable", {}, S);
    b.on((m) => { if (m.method === "Network.requestWillBeSent" && m.sessionId === S) asked.push(m.params.request.url); });
    await b.load(S, `${s.url}/a/${d.id}`, { settle: 1500 });
    await run("window.openRender.setView(1, 400, 100)");
    // what the open board says at its heading, read in its frame as a comment reads it (it is sandboxed)
    const shown = `(async () => { const m = await import("/viewer/design.js"); const w = await m.commentHost().wordsAt("w.dc.html", 60, 60, { live: true }); return w?.words || ""; })()`;
    await until(`(${shown}).then((w) => w === "First words")`, "the board live");
    // nothing happens: a few reconnects, no canvas and no list of boards read
    await wait(2000);
    const n0 = asked.length;
    await wait(5000);
    const idle = asked.slice(n0).filter((u) => /\/canvas(\?|$)|files\?times=1/.test(u));
    assert.deepEqual(idle, [], "nothing more asked while nothing changes");
    assert.ok(asked.slice(n0).some((u) => /\/api\/artifacts\/[^/]+(\?|$)/.test(u)), "it does read again as the hosted page does");
    // an agent writes the board's file (write_file, edit_file)
    const t0 = Date.now();
    await fetch(`${s.url}/api/artifacts/${d.id}/files/project/w.dc.html`, { method: "PUT", body: page("Words the agent wrote"), headers: AGENT });
    await until(`(${shown}).then((w) => w === "Words the agent wrote")`, "the agent's words on the open board");
    const secs = (Date.now() - t0) / 1000;
    assert.ok(secs < 8, `shown in ${secs} s`);
    // and design_ops board.html
    await fetch(`${s.url}/api/artifacts/${d.id}/files/project/w.dc.html?read=1`, { headers: AGENT });
    const third = await api("POST", `/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.html", file: "w.dc.html", html: page("Third words") }], client: "mcp", as: "agent", name: "Claude" }, AGENT);
    assert.ok(!third.error, JSON.stringify(third));
    await until(`(${shown}).then((w) => w === "Third words")`, "board.html on the open board");
  } finally {
    b.close();
    await s.stop();
    await wait(500);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
