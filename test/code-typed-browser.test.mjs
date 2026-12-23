// What a person typed in a web page and hasn't sent yet stays when an agent (or another tab) changes the page's code:
// the new version waits, with a line that says so, and comes in by itself once the words are sent, or at once when the
// person asks for it. With nothing typed, a change shows straight away as before. In a real Chrome.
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

const PAGE = (title) => `<!doctype html><html><head><meta charset="utf-8"><title>List</title>
<style>body{margin:0;font:16px system-ui} #what{position:absolute;left:20px;top:20px;width:300px;height:36px} #note{position:absolute;left:20px;top:80px;width:300px;height:60px}</style></head>
<body><form id="add"><input id="what" type="text" autocomplete="off"></form><textarea id="note"></textarea><h1 style="position:absolute;top:160px;left:20px">${title}</h1>
<script>document.getElementById("add").onsubmit = (e) => { e.preventDefault(); document.getElementById("what").value = ""; };</script></body></html>`;

test("words typed in a page aren't swept away when an agent changes its code; the new version waits for them", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-code-typed-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const client = { async call(method, p, body, { raw = false, type } = {}) { const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) }); if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(r.status)), { status: r.status, data: j }); } return raw ? Buffer.from(await r.arrayBuffer()) : r.json(); } };
  const agent = makeTools({ client, link: (p) => p, agent: () => "Builder" });
  try {
    const made = JSON.parse(await agent.call("create_code", { kind: "html", title: "Packing list", code: PAGE("One") }));
    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const click = async (x, y) => { for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }, sessionId); };
    const type = async (text) => { for (const ch of text) await b.send("Input.dispatchKeyEvent", { type: "char", text: ch }, sessionId); };
    const enter = async () => { for (const t of ["rawKeyDown", "char", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type: t, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(t === "char" ? { text: "\r" } : {}) }, sessionId); };
    // The frame on show: its address (the version it runs) and a mark of this very element.
    const frame = () => run(`(() => { const f = document.querySelector("iframe.cv-frame:not(.next)"); if (!f) return null; f.dataset.seen ||= String(Math.random()); return { src: f.getAttribute("src"), mark: f.dataset.seen, top: f.getBoundingClientRect().top, left: f.getBoundingClientRect().left }; })()`);
    const held = () => run(`(() => { const n = [...document.querySelectorAll("button[data-k=take]")].find((e) => e.offsetParent); return n ? n.closest("[hidden]") ? "" : n.parentElement.textContent : ""; })()`);
    const until = async (fn, ms = 6000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { if ((v = await fn())) return v; await wait(100); } return v; };
    const edit = (from, to) => agent.call("edit_code", { id: made.id, edits: [{ find: `>${from}</h1>`, replace: `>${to}</h1>` }] });

    await b.load(sessionId, `${s.url}/a/${made.id}`, { settle: 800 });
    const f1 = await until(async () => { const f = await frame(); return f?.src?.includes("h=") && f; });
    assert.ok(f1, "the page runs");
    await wait(600);

    // Nothing typed yet: an agent's change shows at once, as before.
    await edit("One", "Two");
    const f2 = await until(async () => { const f = await frame(); return f && f.src !== f1.src && f; });
    assert.ok(f2, "with nothing typed, the new version comes in");
    await wait(800);

    // Half a word in the box and a note: the agent's next change waits for them.
    await click(f2.left + 100, f2.top + 38);
    await type("Sunscr");
    await click(f2.left + 100, f2.top + 110);
    await type("Passports");
    await edit("Two", "Three");
    await wait(1500);
    const f3 = await frame();
    assert.equal(f3.mark, f2.mark, "the page with the typed words stays on show");
    assert.equal(f3.src, f2.src);
    assert.match(await until(held), /typed/i, "a line says why the new version waits");

    // Asked for, it comes in at once.
    await run(`[...document.querySelectorAll("button[data-k=take]")].find((e) => e.offsetParent).click()`);
    const f4 = await until(async () => { const f = await frame(); return f && f.src !== f2.src && f; });
    assert.ok(f4, "Show the new version brings it in");
    assert.equal(await held(), "", "and the line goes");
    await wait(800);

    // Typed, then sent (the form empties the box): the waiting version comes in by itself.
    await click(f4.left + 100, f4.top + 38);
    await type("Tent");
    await edit("Three", "Four");
    await wait(1200);
    assert.equal((await frame()).mark, f4.mark, "it waits while the word is in the box");
    await enter();
    const f5 = await until(async () => { const f = await frame(); return f && f.src !== f4.src && f; }, 8000);
    assert.ok(f5, "once the word is sent, the new version comes in by itself");
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
