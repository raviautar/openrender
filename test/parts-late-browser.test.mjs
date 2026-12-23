// A render's page loads comments, the side panel and what agents changed after its kind's own script (viewer/artifact.js
// parts): a press on Comment or on the side panel's button while their script is still on its way is kept and done once
// it is in; a doc asks for neither. In a real Chrome, the two scripts held back on their way. Needs Chrome (skipped
// without it); OPENRENDER_TEST_BROWSER=0 skips it too.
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

test("a press on Comment or the side panel before their script is in is done once it is; a doc loads neither", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-parts-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const d = await call("/api/artifacts", { type: "design", title: "Bakery signs" });
    await call(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "home.dc.html", entry: { x: 0, y: 0, w: 390, h: 600, title: "Home" }, html: "<!doctype html><html><body><h1>Home</h1></body></html>" }] });
    const doc = await call("/api/artifacts", { type: "doc", title: "Opening plan" });
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const until = async (expr, what, n = 100) => { for (let i = 0; i < n; i++) { if (await run(expr)) return; await wait(100); } assert.fail(what); };
    // comments.js and panel.js wait on their way until let through; every script asked for is noted
    const held = [], asked = [];
    await b.send("Network.enable", {}, S);
    await b.send("Fetch.enable", { patterns: [{ urlPattern: "*/viewer/*.js*", requestStage: "Request" }] }, S);
    const done = new Set();
    // (once with a test that never says yes: it hears every one)
    b.once("Fetch.requestPaused", S, (m) => {
      const name = m.request.url.split("?")[0].split("/").pop();
      asked.push(name);
      if ((name === "comments.js" || name === "panel.js") && !done.has(name)) held.push([name, m.requestId]);
      else b.send("Fetch.continueRequest", { requestId: m.requestId }, S).catch(() => {});
      return false;
    }).catch(() => {});
    await b.load(S, `${s.url}/a/${d.id}`, { settle: 300 });
    await run(`localStorage.setItem("oa-asked-agent:${d.id}", "1")`);
    await until(`!!document.querySelector("#world .board") && !!document.querySelector("#comments-btn") && !document.querySelector("#comments-btn").closest("[hidden]")`, "the design and its Comment button");
    assert.deepEqual(held.map((h) => h[0]).sort(), ["comments.js", "panel.js"], "both asked for, and held");
    await run(`document.querySelector("#comments-btn").click(); document.querySelector("#panel-btn").click(); true`);
    await wait(300);
    assert.equal(await run(`document.querySelector("#comments-btn").getAttribute("aria-pressed") === "true" || document.body.classList.contains("side-open")`), false, "nothing yet");
    for (const [name, id] of held) { done.add(name); await b.send("Fetch.continueRequest", { requestId: id }, S); }
    await until(`document.querySelector("#comments-btn").getAttribute("aria-pressed") === "true"`, "Comment is on once comments.js is in");
    await until(`document.body.classList.contains("side-open")`, "the side panel opened once panel.js is in");

    asked.length = 0;
    await b.load(S, `${s.url}/a/${doc.id}`, { settle: 2500 });
    await until(`!!document.querySelector(".doc-editor")`, "the doc");
    assert.ok(asked.includes("doc.js") && asked.includes("agent-live.js"), asked.join(" "));
    assert.ok(!asked.includes("comments.js") && !asked.includes("panel.js") && !asked.includes("inspect.js"), `a doc doesn't ask for them: ${asked.filter((n) => /comments|panel|inspect/.test(n)).join(" ")}`);
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
