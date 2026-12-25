// A wide table in a dashboard on a phone shows that it goes on to the side: its box fades at the right edge, and once
// scrolled to the end at the left one instead, while the rows' names stay in place. And the end of a long page scrolls clear of the toolbar. In a real Chrome.
// Needs Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0 skips it too.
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
const cols = ["Product", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Items", "Revenue"];
const PAGE = `<h1>Week</h1><div class="scroll" style="overflow:auto"><table id="wide"><tr>${cols.map((c) => `<th>${c}</th>`).join("")}</tr>
<tr>${cols.map((c, i) => `<td>${i ? 100 + i : "Rye loaf"}</td>`).join("")}</tr>
<tr id="late" style="background:rgba(200, 40, 40, 0.2)">${cols.map((c, i) => `<td>${i ? 90 + i : "Bun"}</td>`).join("")}</tr></table></div>
<div class="scroll" style="overflow:auto"><table id="narrow"><tr><th>A</th><th>B</th></tr></table></div>
<style>#wide td, #wide th { padding: 6px 28px; white-space: nowrap }</style>`;

test("a wide table on a phone fades at the side where it goes on", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-dash-wide-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", "--disable-features=IsolateSandboxedIframes", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const client = { async call(method, p, body) { const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) }); if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(r.status)), { status: r.status }); } return r.json(); } };
  const agent = makeTools({ client, link: (p) => p, agent: () => "Builder" });
  try {
    const { id } = JSON.parse(await agent.call("create_artifact", { type: "dashboard", title: "Week" }));
    await agent.call("edit_dashboard", { id, writes: [{ op: "set", path: "files/index.html", data: { text: PAGE } }] });
    const { sessionId } = await b.page(390, 844);
    const run = async (expression, more = {}) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, ...more }, sessionId)).result?.value;
    await b.load(sessionId, `${s.url}/a/${id}`, { settle: 300 });
    const inFrame = async (expr) => {
      for (const f of (await b.send("Page.getFrameTree", {}, sessionId)).frameTree.childFrames || []) {
        const { executionContextId } = await b.send("Page.createIsolatedWorld", { frameId: f.frame.id }, sessionId).catch(() => ({}));
        const v = executionContextId && await run(`document.getElementById("wide") ? (${expr}) : null`, { contextId: executionContextId }).catch(() => null);
        if (v != null) return v;
      }
      return null;
    };
    const classes = `[document.getElementById("wide").parentElement.className, document.getElementById("narrow").parentElement.className]`;
    let c = null;
    for (let i = 0; i < 60 && !(c = await inFrame(classes))?.[0]?.includes("dash-more"); i++) await wait(100);
    assert.match(c[0], /dash-more-r/, "the wide one fades at the right");
    assert.doesNotMatch(c[0], /dash-more-l/);
    assert.doesNotMatch(c[1], /dash-more/, "one that fits doesn't");
    await inFrame(`(() => { const e = document.getElementById("wide").parentElement; e.scrollLeft = e.scrollWidth; return 1; })()`);
    for (let i = 0; i < 30 && /dash-more-r/.test((c = await inFrame(classes))[0]); i++) await wait(100);
    assert.match(c[0], /dash-more-l/, "at the end it fades at the left");
    assert.doesNotMatch(c[0], /dash-more-r/);
    // the names stay at the left, on their row's own ground, so what goes by under them doesn't show through
    const names = await inFrame(`(() => { const t = document.getElementById("wide"), box = t.parentElement.getBoundingClientRect(); return [...t.rows].map((r) => { const c = r.cells[0], b = c.getBoundingClientRect(), g = getComputedStyle(c); return { x: Math.round(b.left - box.left), top: document.elementFromPoint(b.left + 8, b.top + b.height / 2) === c, ground: g.backgroundColor, over: g.backgroundImage }; }); })()`);
    for (const n of names) { assert.equal(n.x, 0, "a name stays at the left"); assert.ok(n.top, "and lies over the numbers"); assert.match(n.ground, /^rgb\(/, "on a ground that covers"); }
    assert.match(names[2].over, /rgba\(200, 40, 40, 0\.2\)/, "a row's own colour stays");
    assert.equal(names[1].over, "none");

    // a page longer than the phone: at its end the last row stands clear of the toolbar over it; a short one gets no room
    const top = await run(`document.querySelector(".dx-toolbar").getBoundingClientRect().top - document.querySelector(".dx-frame").getBoundingClientRect().top`);
    const has = `document.documentElement.hasAttribute("data-oa-room") ? 1 : 0`;
    assert.equal(await inFrame(has), 0, "a page that fits has no room to scroll to");
    await inFrame(`(() => { const p = document.createElement("div"); p.id = "long"; p.innerHTML = "<p>row</p>".repeat(60); document.getElementById("wide").closest("#dash-root").append(p); return 1; })()`);
    for (let i = 0; i < 30 && !(await inFrame(has)); i++) await wait(100);
    const end = await inFrame(`(() => { document.documentElement.scrollTop = 1e6; return document.getElementById("long").lastChild.getBoundingClientRect().bottom; })()`);
    assert.ok(end <= top, `the last row ends at ${end}, the toolbar starts at ${top}`);
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
