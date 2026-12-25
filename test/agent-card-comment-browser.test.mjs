// An agent that changed a design and asked something in a comment meanwhile: its card says so and opens that comment
// (viewer/agent-live.js, artifact.js agentTalk), and the Comment button carries how many comments ask (comments.js
// markButton). In a real Chrome. Needs Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0 skips it too.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";
import { makeTools } from "../mcp/tools.mjs";

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;

test("the agent's card names the comment it asked in, and opens it; the Comment button counts what asks", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-card-comment-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const client = {
    async call(method, p, body, { raw = false, type } = {}) {
      const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || String(r.status));
      return raw ? Buffer.from(await r.arrayBuffer()) : r.json();
    },
  };
  const T = makeTools({ client, link: (p) => p, agent: () => "Builder" });
  const ok = async (name, args) => { const r = await T.call(name, args); try { return JSON.parse(r); } catch { return r; } };
  const person = async (id, body) => (await fetch(`${s.url}/api/artifacts/${id}/${body ? "comments" : "opened"}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) })).json();
  try {
    const { id } = await ok("create_artifact", { type: "design", title: "Bakery" });
    await ok("design_ops", { id, ops: [{ op: "board.add", name: "Home", html: "<h1>Crumb</h1>", w: 800, h: 500 }] });
    await person(id);      // (read before: a first read gets no card)
    const t = await person(id, { text: "Bigger button, please.", anchor: { board: "Home.dc.html", x: 100, y: 100 } });
    await wait(1100);
    await ok("design_ops", { id, ops: [{ op: "board.update", file: "Home.dc.html", set: { h: 600 } }] });
    await ok("reply_to_comment", { id, thread: t.id, text: "Made it taller. Should the button be red too?" });
    await wait(6500);      // the card shows once the agent has stopped
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const until = async (expr, what) => { for (let i = 0; i < 80; i++) { if (await run(expr)) return; await wait(100); } assert.fail(what); };
    await b.load(S, `${s.url}/a/${id}`, { settle: 800 });
    await until(`!document.querySelector(".al-card").hidden`, "the card");
    await until(`/asks you something in a comment/.test(document.querySelector(".al-card").textContent)`, `it says the agent asks something (${await run(`document.querySelector(".al-card").textContent`)})`);
    await until(`document.querySelector("#comments-btn .c-badge")?.textContent === "1"`, "the Comment button says one asks");
    assert.equal(await run(`document.querySelector("#comments-btn").getAttribute("aria-label")`), "Comment, 1 asks you");
    await run(`document.querySelector('.al-card [data-al="talk"]').click()`);
    await until(`document.querySelector(".c-thread .c-text")?.textContent === "Bigger button, please."`, "Open comment opens it");
    assert.equal(await run(`document.querySelector(".al-card").hidden`), true, "and the card goes");
    assert.equal(await run(`document.querySelector(".c-thread .c-where").textContent`), "Home", "the comment's card says what it is on");
    // Answered: nothing asks any more.
    await ok("resolve_comment", { id, thread: t.id }).catch(async () => fetch(`${s.url}/api/artifacts/${id}/comments/${t.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ resolved: true }) }));
    await until(`!document.querySelector("#comments-btn .c-badge")`, "resolved: no count");
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});

test("a phone: on a doc and a sheet the agent's card waits as a line in the top bar, over no words or cells; a tap shows it", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-card-phone-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const j = async (m, p, body) => (await fetch(s.url + p, { method: m, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) })).json();
  const A = { as: "agent", name: "Builder" };
  try {
    const doc = (await j("POST", "/api/artifacts", { type: "doc", title: "Handbook" })).id;
    await j("PUT", `/api/artifacts/${doc}/doc/tabs/t1`, { markdown: "# Welcome\n\nFirst line." });
    const sheet = (await j("POST", "/api/artifacts", { type: "sheet", title: "Orders" })).id;
    await j("POST", `/api/artifacts/${sheet}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["a"]] }] });
    for (const id of [doc, sheet]) await j("POST", `/api/artifacts/${id}/opened`, {});
    await wait(1100);
    await j("PUT", `/api/artifacts/${doc}/doc/tabs/t1`, { markdown: "# Welcome\n\nFirst line.\n\nA line by the agent.", ...A });
    await j("POST", `/api/artifacts/${sheet}/sheet/ops`, { ops: [{ op: "cells.set", at: "B2", values: [["by the agent"]] }], ...A });
    await wait(6500);
    for (const id of [doc, sheet]) {
      const { sessionId: S } = await b.page(390, 844, 2);
      await b.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, S);
      await b.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }, S);
      const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
      const until = async (expr, what) => { for (let i = 0; i < 80; i++) { if (await run(expr)) return; await wait(100); } assert.fail(what); };
      await b.load(S, `${s.url}/a/${id}`, { settle: 1000 });
      const kind = id === doc ? "doc" : "sheet";
      await until(`!!document.querySelector(".al-chip:not([hidden])")`, `${kind}: the top bar says the agent changed it`);
      assert.equal(await run(`document.querySelector(".al-card").hidden`), true, `${kind}: no card over the page`);
      const at = await run(`(() => { const r = document.querySelector(".al-chip").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      await b.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at[0], y: at[1] }] }, S);
      await wait(30);
      await b.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }, S);
      await until(`!document.querySelector(".al-card").hidden`, `${kind}: a tap on it shows the card`);
    }
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});

// Every press on the card stays inside it, however many it has (Undo, Go there, See what changed, Open comment).
test("the agent's card with all its presses: none sticks out of it", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-card-presses-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const j = async (m, p, body) => (await fetch(s.url + p, { method: m, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) })).json();
  try {
    const { id } = await j("POST", "/api/artifacts", { type: "design", title: "Presses" });
    await j("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.add", file: "home.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "Home" }, html: "<h1>Home</h1>" }] });
    const t = await j("POST", `/api/artifacts/${id}/comments`, { text: "Bigger title?", anchor: { board: "home.dc.html", x: 60, y: 60 } });
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const until = async (expr, what) => { for (let i = 0; i < 120; i++) { if (await run(expr)) return; await wait(100); } assert.fail(`${what}: ${await run(`document.querySelector(".al-card")?.textContent`)}`); };
    await b.load(S, `${s.url}/a/${id}`, { settle: 800 });
    await run("window.openRender.setView(1, 100, 0)");
    // an agent's change while he looks: a board far off, and an answer to his comment
    await j("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.add", file: "far.dc.html", entry: { x: 9000, y: 0, w: 390, h: 844, title: "Far" }, html: "<h1>Far</h1>" }], client: "mcp", as: "agent", name: "Builder" });
    await j("POST", `/api/artifacts/${id}/comments/${t.id}/messages`, { text: "Made it bigger. Red too?", as: "agent", name: "Builder" });
    await until(`(() => { const c = document.querySelector(".al-card"); return c && !c.hidden && /Go there/.test(c.textContent) && /See what changed/.test(c.textContent) && /Open comment/.test(c.textContent); })()`, "the card with all its presses");
    assert.deepEqual(await run(`(() => { const c = document.querySelector(".al-card").getBoundingClientRect(); return [...document.querySelectorAll(".al-card button")].filter((b) => { const r = b.getBoundingClientRect(); return r.width && (r.left < c.left - 1 || r.right > c.right + 1 || r.bottom > c.bottom + 1); }).map((b) => b.textContent); })()`), [], "no press sticks out of the card");
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
