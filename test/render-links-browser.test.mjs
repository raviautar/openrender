// A link from a doc or a page to another of his renders (/a/<id>) opens it in the same browser tab, with both in the tab
// row, and Back comes back; a link to one that is gone says so and stays; a page's own script that opens a render, with
// no click by him, is refused and said. In a real Chrome. Needs Chrome; OPENRENDER_TEST_BROWSER=0 skips it.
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
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("a link to another of his renders: from a doc and from a page's link, in the tab row, Back; gone; never by a script", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-render-links-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const client = { async call(method, p, body) { const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) }); if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(r.status)), { status: r.status }); } return r.json(); } };
  const agent = makeTools({ client, link: (p) => p, agent: () => "Builder" });
  const made = async (name, args) => JSON.parse(await agent.call(name, args));
  try {
    const poster = await made("create_artifact", { type: "design", title: "Bake sale poster" });
    const plan = await made("create_artifact", { type: "doc", title: "Bake sale plan" });
    await agent.call("write_doc", { id: plan.id, markdown: `# Bake sale plan\n\nThe [poster](/a/${poster.id}) goes up on Monday. A [gone one](/a/NoSuchRender1).\n` });
    const page = await made("create_code", { kind: "html", title: "Bake sale page", code: `<!doctype html><html><body style="margin:0"><a id="go" href="/a/${poster.id}" style="display:block;margin:40px;padding:14px;width:160px;background:#333;color:#fff">See the poster</a></body></html>\n` });
    const sneak = await made("create_code", { kind: "html", title: "Sneaky page", code: `<!doctype html><html><body><p>Hi</p><script>setTimeout(() => window.open("/a/${poster.id}"), 400)</script></body></html>\n` });

    const { sessionId } = await b.page(1440, 900);
    const send = (m, p) => b.send(m, p, sessionId);
    const run = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;
    const until = async (expression, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(100)) { const v = await run(expression); if (v) return v; } return run(expression); };
    const click = async ([x, y]) => { for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); };
    const tabs = () => run(`[...document.querySelectorAll(".tabs-row .tab")].map((e) => (e.classList.contains("cur") ? "*" : "") + e.textContent.trim()).join(" | ")`);
    const linkAt = (words) => until(`(() => { const a = [...document.querySelectorAll(".doc-editor a")].find((x) => x.textContent === ${JSON.stringify(words)}); if (!a) return null; const r = a.getBoundingClientRect(); return r.width ? [r.left + 4, r.top + r.height / 2] : null; })()`);
    const go = (url) => b.load(sessionId, url, { settle: 300 });

    // From the doc: the poster opens here, both in the row; Back is the doc again.
    await go(`${s.url}/a/${plan.id}`);
    await click(await linkAt("poster"));
    await until(`location.pathname === "/a/${poster.id}" && document.querySelectorAll(".tabs-row .tab").length === 2`);
    assert.equal(await tabs(), "Bake sale plan | *Bake sale poster");
    await run(`history.back()`);
    assert.ok(await until(`location.pathname === "/a/${plan.id}" && !!document.querySelector(".doc-editor a")`));
    assert.equal(await tabs(), "*Bake sale plan | Bake sale poster");

    // One that's gone: said, and it stays.
    await click(await linkAt("gone one"));
    assert.match(await until(`document.querySelector(".toast")?.textContent`), /isn't one of yours, or it's gone/);
    assert.equal(await run(`location.pathname`), `/a/${plan.id}`);

    // From a page (opened with tabs open: it joins them after the doc in front): his click on its link opens the poster; Back.
    await go(`${s.url}/a/${page.id}`);
    const at = await until(`(() => { const f = document.querySelector("iframe"); const r = f?.getBoundingClientRect(); return r?.width ? [r.left + 60, r.top + 62] : null; })()`);
    await wait(800);       // the page drawn in its frame
    await click(at);
    await until(`location.pathname === "/a/${poster.id}"`);
    assert.equal(await tabs(), "Bake sale plan | Bake sale page | *Bake sale poster");
    await run(`history.back()`);
    assert.ok(await until(`location.pathname === "/a/${page.id}"`));

    // A page's own script, nobody clicked: not opened, and said.
    await go(`${s.url}/a/${sneak.id}`);
    assert.match(await until(`document.body.innerText.match(/The render tried to open another render by itself[^\\n]*/)?.[0]`), /Only a click opens one/);
    assert.equal(await run(`location.pathname`), `/a/${sneak.id}`);
  } finally {
    b.close();
    await s.stop();
  }
});
