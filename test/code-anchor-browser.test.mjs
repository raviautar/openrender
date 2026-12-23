// A link to a part of a web page (/a/<id>#party) reaches the page as its own location.hash, with hashchange, so a page that
// shows its views by the hash (an order form and its #orders list) opens on the one linked; a later hash in the address
// too. In a real Chrome.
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
const PAGE = `<!doctype html><html><body><p id="v"></p>
<script>const show = () => { document.getElementById("v").textContent = "view " + (location.hash.slice(1) || "home"); }; show(); addEventListener("hashchange", show);</script>
</body></html>\n`;

test("a link's #part is the page's own hash: a page that routes by it opens on the view linked, and follows the address", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-code-anchor-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", "--disable-features=IsolateSandboxedIframes", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const client = { async call(method, p, body) { const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) }); if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(r.status)), { status: r.status }); } return r.json(); } };
  const agent = makeTools({ client, link: (p) => p, agent: () => "Builder" });
  try {
    const { id } = JSON.parse(await agent.call("create_code", { kind: "html", title: "Views", code: PAGE }));
    const { sessionId } = await b.page(1280, 800);
    const run = async (expression, more = {}) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, ...more }, sessionId)).result?.value;
    // what the page's frame shows
    const shown = async () => {
      for (const f of (await b.send("Page.getFrameTree", {}, sessionId)).frameTree.childFrames || []) {
        const { executionContextId } = await b.send("Page.createIsolatedWorld", { frameId: f.frame.id }, sessionId).catch(() => ({}));
        const t = executionContextId && await run(`document.getElementById("v")?.textContent || ""`, { contextId: executionContextId }).catch(() => "");
        if (t) return t;
      }
      return "";
    };
    const until = async (want) => { let t = ""; for (let i = 0; i < 60 && (t = await shown()) !== want; i++) await wait(100); return t; };
    await b.load(sessionId, `${s.url}/a/${id}#party`, { settle: 300 });
    assert.equal(await until("view party"), "view party", "it opens on the view linked");
    await run(`location.hash = "orders"`);
    assert.equal(await until("view orders"), "view orders", "and follows the address");
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
