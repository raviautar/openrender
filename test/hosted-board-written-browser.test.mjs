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
const his = (words) => `<!doctype html><html><head><script src="./support.js"></script></head><body style="margin:0;font:16px sans-serif"><main style="padding:40px"><h1 style="margin:0 0 12px;font-size:40px">${words}</h1><p>Seeds and soil.</p></main></body></html>`;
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
    await b.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/info*", requestStage: "Response" }, { urlPattern: "*/api/events*", requestStage: "Request" }, { urlPattern: "*/files?times=1*", requestStage: "Request" }] }, S);
    let noList = false;
    b.on(async (m) => {
      if (m.method !== "Fetch.requestPaused" || m.sessionId !== S) return;
      const { requestId, request } = m.params;
      if (request.url.includes("times=1")) return b.send(noList ? "Fetch.failRequest" : "Fetch.continueRequest", { requestId, ...(noList ? { errorReason: "Failed" } : {}) }, S).catch(() => {});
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
    // someone else adds a board (the canvas changes): drawn, and the open board keeps its frame, not loaded again
    await run(`window.__f = document.querySelector('.board[data-file="w.dc.html"] iframe'); window.__loads = 0; window.__f.addEventListener("load", () => window.__loads++)`);
    await api("POST", `/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "x.dc.html", entry: { x: 500, y: 0, w: 390, h: 400, title: "X" }, html: page("Another") }], client: "mcp", as: "agent", name: "Claude" }, AGENT);
    await until(`!!document.querySelector('.board[data-file="x.dc.html"]')`, "the new board drawn");
    await wait(1500);
    assert.equal(await run(`document.querySelector('.board[data-file="w.dc.html"] iframe') === window.__f && window.__loads === 0`), true, "the open board's frame stays as it was");
    // a new board, the list of files not read just then (a bad line), and the board written again: it shows the words it has now
    noList = true;
    await api("POST", `/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "y.dc.html", entry: { x: 0, y: 450, w: 390, h: 300, title: "Y" }, html: page("As it came") }], client: "mcp", as: "agent", name: "Claude" }, AGENT);
    const y = shown.replace("w.dc.html", "y.dc.html");
    await until(`(${y}).then((w) => w === "As it came")`, "the new board live");
    await fetch(`${s.url}/api/artifacts/${d.id}/files/project/y.dc.html`, { method: "PUT", body: page("As it is now"), headers: AGENT });
    noList = false;
    await until(`(${y}).then((w) => w === "As it is now")`, "the new board's words as they are now");
  } finally {
    b.close();
    await s.stop();
    await wait(500);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

// The hosted site, as a page sees it: told it is hosted, its events answer hello and close.
async function hosted(b, S) {
  await b.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/info*", requestStage: "Response" }, { urlPattern: "*/api/events*", requestStage: "Request" }] }, S);
  b.on(async (m) => {
    if (m.method !== "Fetch.requestPaused" || m.sessionId !== S) return;
    const { requestId, request } = m.params;
    if (request.url.includes("/api/events")) return b.send("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "text/event-stream" }, { name: "cache-control", value: "no-store" }], body: Buffer.from("retry: 1500\nevent: hello\ndata: {}\n\n").toString("base64") }, S).catch(() => {});
    const body = await b.send("Fetch.getResponseBody", { requestId }, S).catch(() => null);
    let info = {}; try { info = JSON.parse(body.base64Encoded ? Buffer.from(body.body, "base64").toString() : body.body); } catch {}
    b.send("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "application/json" }], body: Buffer.from(JSON.stringify({ ...info, hosted: true })).toString("base64") }, S).catch(() => {});
  });
}

// His own words typed in a board are drawn already: the board isn't loaded again on a later check (no flicker, what he
// picked stays picked). A second window of his shows them; an agent's write in the same seconds is drawn, on that board
// and on his.
test("hosted: his own edit in a board never loads it again, in the window he typed in; another window and an agent's write still show", { skip, timeout: 150000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  // two windows, each in a browser of its own: both are shown (a tab behind another lets go of its events)
  const dirs = [1, 2].map(() => fs.mkdtempSync(path.join(os.tmpdir(), "or-hosted-own-")));
  const [b, b2] = dirs.map((dir) => openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`])));
  try {
    const api = async (method, p, body, head = {}) => (await fetch(s.url + p, { method, headers: { "content-type": "application/json", ...head }, body: body == null ? undefined : JSON.stringify(body) })).json();
    const d = await api("POST", "/api/artifacts", { type: "design", title: "Hosted own" });
    await api("POST", `/api/artifacts/${d.id}/canvas/ops`, { ops: [
      { op: "board.add", file: "w.dc.html", entry: { x: 0, y: 0, w: 390, h: 400, title: "W" }, html: his("First words") },
      { op: "board.add", file: "v.dc.html", entry: { x: 450, y: 0, w: 390, h: 400, title: "V" }, html: his("Other board") },
    ] });
    // loads(): the boards whose frame it loaded again; checks: how often it asked what the boards hold
    const open = async (b) => {
      const { sessionId: S } = await b.page(1440, 900);
      await hosted(b, S);
      const checks = [];
      await b.send("Network.enable", {}, S);
      b.on((m) => {
        if (m.method !== "Network.requestWillBeSent" || m.sessionId !== S) return;
        const u = m.params.request.url;
        if (/files\?times=1/.test(u)) checks.push(u);
      });
      await b.load(S, `${s.url}/a/${d.id}`, { settle: 1500 });
      const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
      await run(`localStorage.setItem("oa-asked-agent:${d.id}", "1")`);
      await run("window.openRender.setView(1, 400, 100)");
      // a board's frame given its file again, or made anew
      await run(`(() => { window.__loads = []; new MutationObserver((ms) => { for (const m of ms) { if (m.type === "attributes" && m.target.tagName === "IFRAME") window.__loads.push(m.target.closest(".board")?.dataset.file); for (const n of m.addedNodes || []) if (n.tagName === "IFRAME") window.__loads.push(n.closest(".board")?.dataset.file); } }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["src", "srcdoc"] }); return 1; })()`);
      const loads = () => run("window.__loads.slice()");
      const words = (file) => `(async () => { const m = await import("/viewer/design.js"); const w = await m.commentHost().wordsAt(${JSON.stringify(file)}, 60, 60, { live: true }); return w?.words || ""; })()`;
      const until = async (expr, what, ms = 12000) => { const t = Date.now(); for (;;) { const v = await run(expr); if (v) return v; if (Date.now() - t > ms) throw new Error(`waited too long: ${what}`); await wait(150); } };
      return { S, run, until, words, loads, checks };
    };
    const A = await open(b), B = await open(b2);
    await A.until(`(${A.words("w.dc.html")}).then((w) => w === "First words")`, "w live in A");
    await B.until(`(${B.words("w.dc.html")}).then((w) => w === "First words")`, "w live in B");
    await wait(2500);
    // he types in w's heading, in window A, and leaves it picked
    const [x, y] = await A.run(`(() => { const r = document.querySelector('.board[data-file="w.dc.html"]').getBoundingClientRect(); return [r.left + 100, r.top + 64]; })()`);
    await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none" }, A.S);
    for (const c of [1, 2]) { await b.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: c }, A.S); await b.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: c }, A.S); }
    await A.until(`!!document.querySelector('.board.inspect-editing')`, "the heading's words open");
    for (const type of ["rawKeyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 4, ...(type === "rawKeyDown" ? { commands: ["selectAll"] } : {}) }, A.S);
    await b.send("Input.insertText", { text: "His words" }, A.S);
    await wait(200);
    const c0 = A.checks.length;      // nothing is checked while he types, so the next check is one after his words went out
    for (const type of ["rawKeyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }, A.S);
    await A.until(`!!document.querySelector('#el-bar')`, "the heading picked");
    const file = async () => (await fetch(`${s.url}/api/artifacts/${d.id}/files/project/w.dc.html`)).text();
    for (let i = 0; i < 60 && !(await file()).includes("His words"); i++) await wait(100);
    assert.ok((await file()).includes("His words"), "his words are written");
    const before = (await A.loads()).length;
    // a few checks go by: window A doesn't load w again and he still has it picked; window B shows his words
    await B.until(`(${B.words("w.dc.html")}).then((w) => w === "His words")`, "his words in his other window");
    await wait(5000);
    assert.ok(A.checks.length - c0 >= 1, "window A did check what the boards hold meanwhile");
    assert.deepEqual((await A.loads()).slice(before), [], "the board he typed in isn't loaded again");
    assert.ok(await A.run(`!!document.querySelector('#el-bar') && !!document.querySelector('.board.inspect-active, .board.inspect-on, .board[data-file="w.dc.html"]')`), "what he picked stays picked");
    // an agent writes the other board in the same seconds as his next words: that board is drawn again, his isn't
    for (const c of [1, 2]) { await b.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: c }, A.S); await b.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: c }, A.S); }
    await A.until(`!!document.querySelector('.board.inspect-editing')`, "the heading's words open again");
    for (const type of ["rawKeyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 4, ...(type === "rawKeyDown" ? { commands: ["selectAll"] } : {}) }, A.S);
    await b.send("Input.insertText", { text: "His next words" }, A.S);
    const put = await fetch(`${s.url}/api/artifacts/${d.id}/files/project/v.dc.html`, { method: "PUT", body: his("The agent wrote this"), headers: AGENT });
    assert.equal(put.status, 200, await put.clone().text());
    for (const type of ["rawKeyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }, A.S);
    for (let i = 0; i < 60 && !(await file()).includes("His next words"); i++) await wait(100);
    const mid = (await A.loads()).length;
    await A.until(`(${A.words("v.dc.html")}).then((w) => w === "The agent wrote this")`, "the agent's board drawn again");
    await wait(4000);
    assert.deepEqual((await A.loads()).slice(mid).filter((f) => f === "w.dc.html"), [], "his board isn't loaded again");
    // the agent then writes his board: it is drawn, with the agent's words
    await fetch(`${s.url}/api/artifacts/${d.id}/files/project/w.dc.html?read=1`, { headers: AGENT });
    await fetch(`${s.url}/api/artifacts/${d.id}/files/project/w.dc.html`, { method: "PUT", body: his("Agent on his board"), headers: AGENT });
    await A.until(`(${A.words("w.dc.html")}).then((w) => w === "Agent on his board")`, "the agent's write on his board");
  } finally {
    b.close();
    b2.close();
    await s.stop();
    await wait(500);
    for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
