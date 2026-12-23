// A web page that uses a design system: its tokens come first in the page, so var(--name) is the system's, and a
// change to the system reaches the open page without a reload. In a real Chrome.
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

// The page says, in what it saves, the colour its button is drawn in now, and which load of the page says so.
const PAGE = `<!doctype html><html><head><style>button { background: var(--color-primary, #000000); color: #fff; }</style></head>
<body><button id="book">Book</button><script>
const load = Math.random().toString(36).slice(2, 8);
setInterval(() => window.storage.set("seen", load + " " + getComputedStyle(document.getElementById("book")).backgroundColor, true), 250);
</script></body></html>`;
const tokens = (hex) => JSON.stringify({ color: { tokens: [{ name: "color-primary", value: hex }, { name: "color-ink", value: "#16202b" }] } });

test("a web page on a design system draws with its tokens, and follows a change to them while it is open", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-code-system-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const client = { async call(method, p, body, { raw = false, type } = {}) { const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) }); if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(r.status)), { status: r.status, data: j }); } return raw ? Buffer.from(await r.arrayBuffer()) : r.json(); } };
  const agent = makeTools({ client, link: (p) => p, agent: () => "Builder" });
  const seen = async (id) => { const r = await fetch(`${s.url}/api/artifacts/${id}/runtime/storage?scope=shared&key=seen`); return r.ok ? (await r.json()).value : ""; };
  const until = async (id, colour, what) => { let v = ""; for (let i = 0; i < 80 && !v.endsWith(colour); i++) { await wait(150); v = await seen(id); } assert.ok(v.endsWith(colour), `${what}: ${v}`); return v.split(" ")[0]; };
  try {
    const sys = (await client.call("POST", "/api/artifacts", { type: "design-system", title: "Shop brand" })).id;
    await agent.call("write_design_system", { id: sys, files: { "tokens.json": tokens("#2456c7") } });
    const made = JSON.parse(await agent.call("create_code", { kind: "html", title: "Slots", code: PAGE }));
    assert.match(await agent.call("use_design_system", { id: made.id, system: sys }), /uses the design system/);
    assert.equal((await client.call("GET", `/api/artifacts/${made.id}/system`)).designSystem, sys);
    const { sessionId } = await b.page(1000, 700);
    await b.load(sessionId, `${s.url}/a/${made.id}`, { settle: 300 });
    const first = await until(made.id, "rgb(36, 86, 199)", "the button is the system's blue");
    // The brand changes while the page is open: the same load of it shows the new blue.
    await agent.call("write_design_system", { id: sys, files: { "tokens.json": tokens("#1d6fe0") } });
    assert.equal(await until(made.id, "rgb(29, 111, 224)", "the new blue reaches the open page"), first, "without a reload");
    // No system any more: its own fallback.
    await agent.call("use_design_system", { id: made.id, system: null });
    await until(made.id, "rgb(0, 0, 0)", "back to the page's own colour");
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
