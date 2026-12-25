// The first seconds of something an agent makes, in a real Chrome: its title and what it will show stand on the page at
// once, for every kind (a new dashboard said "No data yet. Add a CSV", a new brand kit "No colours yet" ten times over),
// and go when the first part comes; what a person made empty says what it always did. Needs Chrome.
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

test("a frame with its title and what it will show, from the first second until the first part is there", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-frame-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const agent = { "x-openrender-session": "sframes1", "x-openrender-agent": "Claude%20Code" };
  const call = async (method, p, body, headers = agent) => { const r = await fetch(s.url + p, { method, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }); assert.ok(r.ok, `${p}: ${r.status} ${r.ok ? "" : await r.text()}`); return r.json(); };
  try {
    const { sessionId } = await b.page(1200, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const until = async (expression, ms = 10000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(100)) { const v = await run(expression); if (v) return v; } return run(expression); };
    const frame = `(() => { const c = document.querySelector(".making-note .mk-frame"), t = (q) => c?.querySelector(q)?.textContent.trim(); return c && [t(".mk-title"), t(".mk-about"), t(".mk-says")]; })()`;
    const about = "Who is waiting, how fast we answer and who is on today.";
    const hidden = (q) => run(`getComputedStyle(document.querySelector(${JSON.stringify(q)})).visibility`);
    const ids = {};
    for (const [type, what, under] of [["data", "dashboard", "#dash-stage"], ["design-system", "design system", "#ds-stage .ds-col"], ["design", "design", "#empty"], ["slides", "deck", "#empty"]]) {
      const a = await call("POST", "/api/artifacts", { type, title: "Support desk", about: `  ${about}\n` });
      ids[type] = a.id;
      await b.load(sessionId, `${s.url}/a/${a.id}`, { settle: 200 });
      assert.deepEqual(await until(frame), ["Support desk", about, `Claude Code is making this ${what}`], type);
      assert.equal(await hidden(under), "hidden", `${type}: nothing says it is empty under it`);
    }
    // the first part comes: the frame goes, and the page is there
    const gone = `!document.querySelector(".making-note") && !document.body.classList.contains("oa-making")`;
    await b.load(sessionId, `${s.url}/a/${ids.data}`, { settle: 200 });
    assert.ok(await until(frame));
    await call("POST", `/api/artifacts/${ids.data}/dash/write`, { writes: [{ op: "set", path: "files/index.html", data: { text: "<h1>Six are waiting</h1>" } }], as: "agent", name: "Claude Code" });
    assert.ok(await until(gone), "the dashboard's page is written");
    assert.equal(await hidden("#dash-stage"), "visible");
    await b.load(sessionId, `${s.url}/a/${ids["design-system"]}`, { settle: 200 });
    assert.ok(await until(frame));
    await call("POST", `/api/artifacts/${ids["design-system"]}/ds/files`, { files: { "tokens.json": JSON.stringify({ color: { tokens: [{ name: "ink", value: "#123456" }] } }) }, as: "agent", name: "Claude Code" });
    assert.ok(await until(gone), "the kit's colours are written");
    // a web page: its frame, not the words of a new page; gone with its first text, and never while the code is open
    const web = await call("POST", "/api/artifacts", { type: "code", kind: "html", title: "Knives", about });
    await b.load(sessionId, `${s.url}/a/${web.id}`, { settle: 200 });
    assert.deepEqual(await until(frame), ["Knives", about, "Claude Code is making this web page"]);
    assert.equal(await run(`[...document.querySelectorAll("#code-stage > *")].every((e) => getComputedStyle(e).visibility === "hidden")`), true);
    const old = (await fetch(`${s.url}/api/artifacts/${web.id}/code`).then((r) => r.json())).hash;
    await call("PUT", `/api/artifacts/${web.id}/code`, { text: "<!doctype html><h1>Sharp by Friday</h1>", base: old, as: "agent", name: "Claude Code" });
    assert.ok(await until(gone), "the page is written");
    // a person's own new dashboard says what to do, and what a person sends as about is nobody's
    const own = await call("POST", "/api/artifacts", { type: "data", title: "Mine", about }, {});
    assert.equal(own.about, undefined);
    await b.load(sessionId, `${s.url}/a/${own.id}`, { settle: 1500 });
    assert.equal(await run(gone), true);
    // on a phone the frame stands inside the screen, and a long title breaks
    const long = await call("POST", "/api/artifacts", { type: "design", title: "Donaudampfschifffahrtsgesellschaftskapitänsmütze home page", about: "x".repeat(400) });
    assert.equal(long.about.length, 240);
    await b.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }, sessionId);
    await b.load(sessionId, `${s.url}/a/${long.id}`, { settle: 200 });
    assert.ok(await until(frame));
    const box = JSON.parse(await run(`(() => { const c = document.querySelector(".mk-frame").getBoundingClientRect(), t = document.querySelector(".mk-title"); return JSON.stringify([c.left, c.right, t.scrollWidth <= t.clientWidth + 1]); })()`));
    assert.ok(box[0] >= 0 && box[1] <= 390 && box[2], JSON.stringify(box));
  } finally {
    b.close();
    await wait(800);
    fs.rmSync(dir, { recursive: true, force: true });
    await s.stop();
  }
});
