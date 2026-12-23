// An older version of a page that keeps data, opened in its version history, reads what is saved, so a list doesn't
// look lost; it still can't write. (It used to get no answer at all: the history shows a version in a frame of the
// page, and only a page on top was connected.) In a real Chrome.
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

// The page says what it got by throwing it, so the words show in the panel of the page around it.
const PAGE = (n) => `<!doctype html><html><body><h1>v${n}</h1><script>
(async () => {
  let got; try { got = "read " + (await window.storage.get("list", true)).value; } catch (e) { got = "no read: " + e.code; }
  try { await window.storage.set("list", "changed", true); got += ", wrote"; } catch (e) { got += ", no write: " + e.code; }
  throw new Error("Probe " + got);
})();
</script></body></html>`;

test("an older version of a page in its history reads the saved data and doesn't write", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-code-version-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const client = { async call(method, p, body, { raw = false, type } = {}) { const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) }); if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(r.status)), { status: r.status, data: j }); } return raw ? Buffer.from(await r.arrayBuffer()) : r.json(); } };
  const agent = makeTools({ client, link: (p) => p, agent: () => "Builder" });
  try {
    const made = JSON.parse(await agent.call("create_code", { kind: "html", title: "Packing list", code: PAGE(1) }));
    await agent.call("render_storage", { id: made.id, scope: "shared", set: { list: "tent, torch" } });
    const first = JSON.parse(await agent.call("list_versions", { id: made.id }))[0].version;
    await agent.call("edit_code", { id: made.id, base: made.hash, code: PAGE(2) });

    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    // The page itself on its code, so the newest version doesn't run (and write) beside the old one.
    await b.load(sessionId, `${s.url}/a/${made.id}#view=code`, { settle: 800 });
    // The first version, as the version history shows it: the page at ?version= in a frame of the page.
    await run(`(() => { const f = document.createElement("iframe"); f.id = "old"; f.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:99"; f.src = "/a/${made.id}?version=${first}#view=preview"; document.body.append(f); })()`);
    let said = "";
    for (let i = 0; i < 80 && !/Probe/.test(said); i++) { await wait(100); said = (await run(`document.getElementById("old")?.contentDocument?.body?.innerText || ""`)) || ""; }
    assert.match(said, /Probe read tent, torch/, "the old version reads what is saved");
    assert.match(said, /no write: read_only/, "and can't change it");
    assert.match(String(await agent.call("render_storage", { id: made.id, scope: "shared", key: "list" })), /tent, torch/, "what is saved stays as it was");
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
