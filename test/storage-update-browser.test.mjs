// Two people add to one shared list at the same moment: with storage.update nothing is lost, as each change is made on
// top of what is saved now and tried again when another came in between. Two tabs each add fifty items at once.
// (A page that reads and then writes the whole list loses some; it goes on working as before.) In a real Chrome.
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

// Each tab starts at the same moment (start), adds fifty at once, and says when it is done in the key done:<tab>.
const PAGE = (start, how) => `<!doctype html><html><body><h1>List</h1><script>
const tab = Math.random().toString(36).slice(2, 8);
const add = ${how === "update"
    ? `(item) => window.storage.update("items", (now) => JSON.stringify([...(now ? JSON.parse(now) : []), item]), true)`
    : `async (item) => { let now = []; try { now = JSON.parse((await window.storage.get("items", true)).value); } catch {} await window.storage.set("items", JSON.stringify([...now, item]), true); }`};
setTimeout(async () => {
  const r = await Promise.allSettled(Array.from({ length: 50 }, (_, i) => add(tab + "-" + i)));
  await window.storage.set("done:" + tab, String(r.filter((x) => x.status === "fulfilled").length), true);
}, ${start} - Date.now());
</script></body></html>`;

test("two tabs that each add fifty items to one shared list at once keep all hundred with storage.update", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-storage-update-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const client = { async call(method, p, body, { raw = false, type } = {}) { const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) }); if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(r.status)), { status: r.status, data: j }); } return raw ? Buffer.from(await r.arrayBuffer()) : r.json(); } };
  const agent = makeTools({ client, link: (p) => p, agent: () => "Builder" });
  const saved = async (id) => (await (await fetch(`${s.url}/api/artifacts/${id}/runtime/storage?scope=shared&prefix=`)).json());
  const value = async (id, key) => { const r = await fetch(`${s.url}/api/artifacts/${id}/runtime/storage?scope=shared&key=${encodeURIComponent(key)}`); return r.ok ? (await r.json()).value : null; };
  async function race(how) {
    const made = JSON.parse(await agent.call("create_code", { kind: "html", title: `List ${how}`, code: PAGE(Date.now() + 6000, how) }));
    const tabs = [await b.page(1000, 700), await b.page(1000, 700)];
    await Promise.all(tabs.map(({ sessionId }) => b.load(sessionId, `${s.url}/a/${made.id}`, { settle: 300 })));
    let done = [];
    for (let i = 0; i < 300 && done.length < 2; i++) { await wait(100); done = (await saved(made.id)).keys?.filter((k) => k.startsWith("done:")) || []; }
    assert.equal(done.length, 2, `both tabs finished (${how})`);
    const told = await Promise.all(done.map((k) => value(made.id, k)));
    const items = JSON.parse((await value(made.id, "items")) || "[]");
    for (const { targetId } of tabs) await b.send("Target.closeTarget", { targetId }).catch(() => {});
    return { items, told };
  }
  try {
    const before = await race("set");
    assert.ok(before.items.length < 100, `reading and writing the whole list loses some: ${before.items.length} of 100`);
    const after = await race("update");
    assert.deepEqual(after.told, ["50", "50"], "every update in both tabs went through");
    assert.equal(after.items.length, 100, "all hundred items are in the list");
    assert.equal(new Set(after.items).size, 100, "each once");
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
