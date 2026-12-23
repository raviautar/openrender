// A whiteboard that uses a design system: a note's fill can be var(--name) of the system's colours, its words are in the
// system's font, a change to the system reaches the open board, and the page's own colours stay its own. In a real Chrome.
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
const tokens = (hex) => JSON.stringify({
  color: { tokens: [{ name: "color-primary", value: hex }, { name: "accent", value: "#f2a23a" }] },
  type: { families: { body: '"Gullwing Sans", system-ui, sans-serif' } },
});

test("a whiteboard on a design system draws with its colours and font, and follows a change to them while it is open", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-wb-system-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const client = { async call(method, p, body, { raw = false, type } = {}) { const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) }); if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(r.status)), { status: r.status, data: j }); } return raw ? Buffer.from(await r.arrayBuffer()) : r.json(); } };
  const agent = makeTools({ client, link: (p) => p, agent: () => "Builder" });
  try {
    const sys = (await client.call("POST", "/api/artifacts", { type: "design-system", title: "Shop brand" })).id;
    await agent.call("write_design_system", { id: sys, files: { "tokens.json": tokens("#2456c7") } });
    const board = JSON.parse(await agent.call("create_artifact", { type: "whiteboard", title: "How the shop works", design_system: sys }));
    assert.equal((await client.call("GET", `/api/artifacts/${board.id}`)).designSystem, sys);
    await agent.call("add_items", { id: board.id, items: [{ kind: "shape", ref: "step", text: "Drop off", x: 0, y: 0, w: 200, h: 100, fill: "var(--color-primary)" }, { kind: "sticky", ref: "note", text: "Book online", x: 260, y: 0 }] });
    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    await b.load(sessionId, `${s.url}/a/${board.id}`, { settle: 1500 });
    await run("window.__sameLoad = 1");
    const look = () => run(`(() => {
      const it = [...document.querySelectorAll("#world .wb-item")].find((e) => e.textContent.includes("Drop off"));
      const fill = it && [it, ...it.querySelectorAll("*")].map((e) => getComputedStyle(e).backgroundColor).find((c) => c !== "rgba(0, 0, 0, 0)");
      const svg = it && [...it.querySelectorAll("path, rect, polygon, ellipse")].map((e) => getComputedStyle(e).fill).find((c) => c && c !== "none");
      return { fill: fill || svg || null, font: it ? getComputedStyle(it).fontFamily : null, page: getComputedStyle(document.documentElement).getPropertyValue("--accent").trim(), same: window.__sameLoad === 1 };
    })()`);
    let got = null;
    for (let i = 0; i < 40 && got?.fill !== "rgb(36, 86, 199)"; i++) { await wait(150); got = await look(); }
    assert.equal(got.fill, "rgb(36, 86, 199)", `the step is the system's blue: ${JSON.stringify(got)}`);
    assert.match(got.font, /Gullwing Sans/, "its words are in the system's font");
    assert.notEqual(got.page.toLowerCase(), "#f2a23a", "the page's own accent is still its own");
    // The brand changes while the board is open.
    await agent.call("write_design_system", { id: sys, files: { "tokens.json": tokens("#1d6fe0") } });
    for (let i = 0; i < 60 && got.fill !== "rgb(29, 111, 224)"; i++) { await wait(150); got = await look(); }
    assert.equal(got.fill, "rgb(29, 111, 224)", "the new blue reaches the open board");
    assert.ok(got.same, "without a reload");
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
