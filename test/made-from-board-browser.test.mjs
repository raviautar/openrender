// A design an agent makes from the whiteboard he is on (lib/http.mjs POST /api/artifacts from, viewer/tabs.js, viewer/
// together.js): the whiteboard's page says so with a link that stays until he opens it, and its Related list has it.
// The MCP names the whiteboard by itself when the connection has just read one (mcp/tools.mjs create_artifact), or
// as made_from. Needs Chrome; OPENRENDER_TEST_BROWSER=0 skips the page.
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
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("create_artifact names the whiteboard just read, or made_from; nothing after another render or after its own writing on one", async () => {
  const sent = [];
  const client = { call: async (m, p, body) => { if (m === "POST" && p.split("?")[0] === "/api/artifacts") { sent.push(body); return { id: "new1", type: body.type, title: "x" }; } return { type: "whiteboard", id: "wb1", pages: [], items: [] }; } };
  const T = makeTools({ client, link: (p) => p, agent: () => "Claude" });
  await T.call("get_whiteboard", { id: "wb1" }).catch((e) => assert.fail(`get_whiteboard: ${e.message}`));
  await T.call("create_artifact", { type: "design", title: "Sign-up" });
  await T.call("get_artifact", { id: "other" }).catch(() => {});
  await T.call("create_artifact", { type: "design", title: "Other" });
  await T.call("create_artifact", { type: "doc", title: "Notes", made_from: "wb2" });
  assert.deepEqual(sent.map((b) => b.from ?? null), ["wb1", null, "wb2"]);
});

test("an agent that wrote on a whiteboard, then is asked for something else, isn't said to have made it from there", async () => {
  const s = await startServer({ watch: false, browser: null });
  try {
    const call = async (method, p, body) => { const r = await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) }); if (!r.ok) throw new Error((await r.json()).error); return r.json(); };
    const T = makeTools({ client: { call }, link: (p) => p, agent: () => "Claude" });
    const made = async (type) => { const { id } = JSON.parse(await T.call("create_artifact", { type, title: type })); return { id, from: (await call("GET", `/api/artifacts/${id}`)).origin?.duplicatedFrom ?? null }; };
    const wb = (await made("whiteboard")).id;
    await T.call("add_items", { id: wb, items: [{ kind: "sticky", text: "Order comes in" }] });
    assert.equal((await made("sheet")).from, null);
    await T.call("get_whiteboard", { id: wb });
    assert.equal((await made("doc")).from, wb, "read, then made: from it");
  } finally { await s.stop(); }
});

test("a design made from the whiteboard he is on: said there with its link, and under Related", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-madefrom-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const agent = { "x-openrender-session": "sboardmade01", "x-openrender-agent": "Claude" };
  const make = async (body, headers = agent) => (await fetch(`${s.url}/api/artifacts`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) })).json();
  try {
    const wb = await make({ type: "whiteboard", title: "Sign-up flow" }, {});
    const { sessionId } = await b.page(1440, 900);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const until = async (expression, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(100)) { const v = await run(expression); if (v) return v; } return run(expression); };
    await b.load(sessionId, `${s.url}/a/${wb.id}`, { settle: 300 });
    await until(`document.readyState === "complete"`);
    await wait(800);       // its first look at what agents made
    assert.equal(await run(`!!document.querySelector("#together-btn")`), false);
    // something else an agent makes is said as being made; what it makes from this whiteboard as made from it
    const other = await make({ type: "doc", title: "Packing list" }, { ...agent, "x-openrender-session": "sotherjob001" });
    await until(`document.querySelector(".made-line")`);
    const d = await make({ type: "design", title: "Sign-up screens", from: wb.id });
    assert.equal(d.origin?.duplicatedFrom, wb.id);
    const line = await until(`[...document.querySelectorAll(".made-line")].map((e) => e.textContent.replace(/\\s+/g, " ").trim()).find((t) => /from this/.test(t))`);
    assert.equal(line, "Claude made “Sign-up screens” from this whiteboard Open");
    assert.ok(await run(`[...document.querySelectorAll(".made-line")].some((e) => /is making “Packing list”/.test(e.textContent))`), "another job is said as before");
    // Related has it, without a reload
    assert.equal(await until(`document.querySelector("#together-btn")?.getAttribute("aria-label")`), "Related: 1 render");
    const rel = await (await fetch(`${s.url}/api/artifacts/${wb.id}/related`)).json();
    assert.deepEqual(rel.made.map((a) => a.id), [d.id]);
    assert.ok(!rel.made.some((a) => a.id === other.id));
    // the other job's line goes after 30 s; this one stays until he opens it (its own time pushed past, as if long gone)
    await run(`(() => { const t = Date.now; Date.now = () => t() + 120000; })()`);
    await wait(1200);
    assert.deepEqual(await run(`[...document.querySelectorAll(".made-line")].map((e) => /from this/.test(e.textContent))`), [true]);
    // its Open goes there
    await run(`[...document.querySelectorAll(".made-line")].find((e) => /from this/.test(e.textContent)).querySelector(".made-open").click()`);
    assert.equal(await until(`location.pathname === "/a/${d.id}" && location.pathname`), `/a/${d.id}`);
    // made from nothing that is here: made all the same, from nothing
    const lone = await make({ type: "design", title: "Loose", from: "nosuchthing1" });
    assert.ok(lone.id && !lone.origin);
  } finally {
    b.close();
    await wait(800);
    fs.rmSync(dir, { recursive: true, force: true });
    await s.stop();
  }
});
